import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as support from "@/app/api/inngest/support/route";
import * as commerce from "@/app/api/inngest/route";

const signingKey = "ab".repeat(32);

function sync(path: string, signed = true) {
  const url = "https://gamerperu.com" + path;
  const body = JSON.stringify({ url });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const headers = new Headers({
    "content-type": "application/json",
    "x-inngest-sync-kind": "in_band",
  });
  if (signed) {
    const signature = createHmac("sha256", signingKey).update(body).update(timestamp).digest("hex");
    headers.set("x-inngest-signature", `t=${timestamp}&s=${signature}`);
  }
  return new NextRequest(url, { method: "PUT", headers, body });
}

describe("registro de Inngest del centro de atención", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("mantiene el endpoint cerrado por defecto y sin clave", async () => {
    vi.stubEnv("SUPPORT_INNGEST_ENABLED", undefined);
    vi.stubEnv("INNGEST_SIGNING_KEY", signingKey);
    for (const method of ["GET", "PUT", "POST"] as const) {
      expect(
        (await support[method](new NextRequest("http://localhost/api/inngest/support", { method })))
          .status
      ).toBe(503);
    }
    vi.stubEnv("SUPPORT_INNGEST_ENABLED", "true");
    vi.stubEnv("INNGEST_SIGNING_KEY", undefined);
    expect((await support.PUT(sync("/api/inngest/support"))).status).toBe(503);
  });

  it("exige sincronización firmada incluso con el modo de desarrollo local solicitado", async () => {
    vi.stubEnv("SUPPORT_INNGEST_ENABLED", "true");
    vi.stubEnv("INNGEST_SIGNING_KEY", signingKey);
    vi.stubEnv("INNGEST_DEV", "1");
    const unsigned = sync("/api/inngest/support", false);
    expect((await support.PUT(unsigned)).status).toBe(401);
    const request = sync("/api/inngest/support");
    request.headers.delete("x-inngest-sync-kind");
    expect((await support.PUT(request)).status).toBe(403);
  });

  it("publica un solo cron en su propia app y conserva las seis funciones comerciales", async () => {
    vi.stubEnv("SUPPORT_INNGEST_ENABLED", "true");
    vi.stubEnv("INNGEST_SIGNING_KEY", signingKey);
    vi.stubEnv("INNGEST_DEV", "0");
    const response = await support.PUT(sync("/api/inngest/support"));
    expect(response.status).toBe(200);
    const manifest = await response.json();
    expect(manifest).toMatchObject({
      app_id: "gamer-peru-soporte",
      url: "https://gamerperu.com/api/inngest/support",
      inspection: { authentication_succeeded: true, mode: "cloud" },
    });
    expect(manifest.functions).toHaveLength(1);
    expect(manifest.functions[0]).toMatchObject({
      id: "gamer-peru-soporte-support-inbox-delivery",
      triggers: [{ cron: "*/2 * * * *" }],
    });
    const commercial = await commerce.PUT(sync("/api/inngest"), undefined);
    expect(commercial.status).toBe(200);
    const other = await commercial.json();
    expect(other.app_id).toBe("gamer-peru");
    expect(other.functions).toHaveLength(6);
    expect(other.functions.map((fn: { id: string }) => fn.id).join(" ")).not.toContain(
      "support-inbox-delivery"
    );
  });
});
