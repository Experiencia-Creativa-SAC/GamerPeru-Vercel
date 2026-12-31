import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { receive } from "@/lib/support/receipt";
import { dispatchSupport, reconcileSupportMail } from "@/lib/support/delivery";
const data = {
  name: "Prueba sintética",
  email: "qa@example.invalid",
  phone: "",
  topic: "Otro tema",
  message: "Mensaje sintético privado",
} as const;
describe.skipIf(
  process.env.DATABASE_URL !== "postgres://postgres:synthetic-local-only@127.0.0.1:56447/supportqa"
)("soporte en PostgreSQL aislado", () => {
  beforeAll(async () => {
    if (
      process.env.DATABASE_URL !==
      "postgres://postgres:synthetic-local-only@127.0.0.1:56447/supportqa"
    )
      throw new Error("Requiere la base aislada del módulo");
    vi.stubEnv("SUPPORT_DATA_KEY_V1", Buffer.alloc(32, 17).toString("base64"));
    await db.execute(
      sql`update support_desk.preferences set telegram=true,sources=array['contacto'],acknowledgement=true`
    );
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("registra una sola vez bajo concurrencia y despacha únicamente datos permitidos", async () => {
    const key = crypto.randomUUID(),
      ip = crypto.randomUUID();
    const refs = await Promise.all(
      Array.from({ length: 4 }, () => receive("contacto", key, data, ip))
    );
    expect(new Set(refs).size).toBe(1);
    expect(refs[0]).toMatch(/^GP-\d{4}-\d{6,}$/);
    await expect(
      receive("contacto", key, { ...data, message: "Un cambio de contenido" }, ip)
    ).rejects.toThrow();
    const [r] = await db.execute(
      sql`select i.sender,count(o.id)::int jobs from support_desk.inquiries i join support_desk.outbox o on o.inquiry_id=i.id where request_key=${key} group by i.id`
    );
    expect(r?.jobs).toBe(2);
    expect(r?.sender).not.toContain(data.email);
    vi.stubEnv("TELEGRAM_NOTIFICATIONS_ENABLED", "true");
    vi.stubEnv("TELEGRAM_CHAT_ID", "123");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "synthetic");
    vi.stubEnv("SUPPORT_EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "synthetic");
    let offline = true;
    const network = vi.fn(async (url: string, init: RequestInit) => {
      if (url.startsWith("https://api.telegram.org/")) {
        expect(JSON.stringify(init.body)).not.toContain(data.email);
        expect(JSON.stringify(init.body)).not.toContain(data.message);
        if (offline) throw new Error("timeout");
        return Response.json({ ok: true, result: { message_id: 1 } });
      }
      if (url === "https://api.resend.com/emails") return Response.json({ id: "synthetic-id" });
      if (url === "https://api.resend.com/emails/synthetic-id")
        return Response.json({ last_event: "delivered" });
      throw new Error("Transmisión inesperada");
    });
    vi.stubGlobal("fetch", network);
    await dispatchSupport();
    const jobs = () =>
      db.execute<{ kind: string; status: string }>(
        sql`select o.kind,o.status from support_desk.outbox o join support_desk.inquiries i on i.id=o.inquiry_id where i.request_key=${key}`
      );
    expect(await jobs()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "telegram", status: "pending" }),
        expect.objectContaining({ kind: "ack", status: "accepted" }),
      ])
    );
    offline = false;
    await db.execute(
      sql`update support_desk.outbox set due_at=now() where inquiry_id=(select id from support_desk.inquiries where request_key=${key})`
    );
    await dispatchSupport();
    await reconcileSupportMail();
    expect(await jobs()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "telegram", status: "accepted" }),
        expect.objectContaining({ kind: "ack", status: "delivered" }),
      ])
    );
  });
});
