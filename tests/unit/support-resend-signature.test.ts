import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/support/resend/route";
vi.mock("@/lib/support/database", () => ({ supportDb: { execute: vi.fn() } }));

describe("webhook de soporte con el formato firmado de Resend", () => {
  const key = randomBytes(32);
  const body = JSON.stringify({ type: "domain.created" });
  async function request(raw: string, signed: string, offset = 0, secret = key) {
    const stamp = String(Math.floor(Date.now() / 1000) + offset);
    const mac = createHmac("sha256", secret)
      .update("msg_test." + stamp + "." + signed)
      .digest("base64");
    vi.stubEnv("SUPPORT_RESEND_WEBHOOK_SECRET", "whsec_" + key.toString("base64"));
    try {
      return await POST(
        new Request("http://localhost/api/support/resend", {
          method: "POST",
          headers: {
            "svix-signature": "v1," + mac,
            "svix-id": "msg_test",
            "svix-timestamp": stamp,
          },
          body: raw,
        })
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }
  it("reconoce una firma reciente e ignora tipos ajenos", async () => {
    expect((await request(body, body)).status).toBe(204);
  });
  it("verifica los bytes y el secreto del entorno", async () => {
    expect((await request(body + " ", body)).status).toBe(401);
    expect((await request(body, body, 0, randomBytes(32))).status).toBe(401);
  });
  it.each([-360, 360])("rechaza desfase %i", async (n) => {
    expect((await request(body, body, n)).status).toBe(401);
  });
  it("limita cuerpos y evita caché", async () => {
    const r = await request("x".repeat(131073), body);
    expect(r.status).toBe(413);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
