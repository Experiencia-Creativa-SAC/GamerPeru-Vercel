import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { recordMailEvent } from "@/lib/support/resend-events";
import { mailStatus } from "@/lib/support/mail-status";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { INQUIRY_NOTICE_VERSION } from "@/lib/support/inquiry-schema";
import { open } from "@/lib/support/private-data";
import { receive } from "@/lib/support/receipt";
import { dispatchSupport, reconcileSupportMail } from "@/lib/support/delivery";
import { addNote, manageInquiry, queueReply, retryJob, searchInbox } from "@/lib/support/admin";
const access = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/rbac", () => ({ requirePermission: access }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const data = {
  privacyNotice: INQUIRY_NOTICE_VERSION,
  name: "Prueba sintética",
  email: "qa@example.invalid",
  phone: "",
  topic: "Otro tema",
  message: "Mensaje sintético privado",
} as const;
const isolated =
  process.env.SUPPORT_INBOX_TEST_DB === "1" &&
  [
    "postgres://postgres:synthetic-local-only@127.0.0.1:56447/support_inbox_test",
    "postgres://postgres:postgres@127.0.0.1:54322/postgres",
  ].includes(process.env.DATABASE_URL ?? "");
describe.skipIf(!isolated)("soporte en PostgreSQL aislado", () => {
  beforeAll(async () => {
    if (!isolated) throw new Error("Requiere la base aislada del módulo");
    // This database is reserved for this suite. The CI database is created per workflow run.
    const [target] = await db.execute(sql`select current_database() as name`);
    if (target?.name === "support_inbox_test") {
      await db.execute(
        sql`truncate support_desk.mail_events, support_desk.attempts, support_desk.outbox, support_desk.entries, support_desk.inquiries, support_desk.limits`
      );
    } else {
      const [existing] = await db.execute(
        sql`select count(*)::int as n from support_desk.inquiries`
      );
      if (process.env.CI !== "true" || existing?.n !== 0)
        throw new Error("Requiere PostgreSQL efímero de CI");
    }
    const owner = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
    try {
      await owner.unsafe(readFileSync("scripts/support/runtime-grants.sql", "utf8")).simple();
      const pwd = randomBytes(32).toString("hex");
      await owner.unsafe("ALTER ROLE gp_support_runtime LOGIN PASSWORD '" + pwd + "'");
      const url = new URL(process.env.DATABASE_URL!);
      url.username = "gp_support_runtime";
      url.password = pwd;
      vi.stubEnv("SUPPORT_DATABASE_URL", url.href);
    } finally {
      await owner.end();
    }
    vi.stubEnv("SUPPORT_DATA_KEY_V1", Buffer.alloc(32, 17).toString("base64"));
    await db.execute(
      sql`update support_desk.preferences set telegram=true,sources=array['contacto'],acknowledgement=true`
    );
  });
  afterAll(async () => {
    if (isolated) await db.execute(sql`ALTER ROLE gp_support_runtime NOLOGIN PASSWORD NULL`);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("aplica privilegios y RLS al usuario autenticado de soporte", async () => {
    const { supportDb } = await import("@/lib/support/database");
    const [permission] = await supportDb.execute(sql`select current_user as identity,
       row_security_active('support_desk.limits') as rls,
       has_column_privilege(current_user,'support_desk.inquiries','sender','UPDATE') as rewrite,
       has_column_privilege(current_user,'support_desk.entries','body','UPDATE') as edit,
       has_table_privilege(current_user,'support_desk.inquiries','DELETE') as remove,
       has_table_privilege(current_user,'support_desk.entries','TRUNCATE') as truncate,
       has_table_privilege(current_user,'public.customer_profiles','SELECT') as customers`);
    expect(permission).toEqual({
      identity: "gp_support_runtime",
      rls: true,
      rewrite: false,
      edit: false,
      remove: false,
      truncate: false,
      customers: false,
    });
    await supportDb.execute(sql`select id,label from support_desk.assignable_staff limit 1`);
    await expect(
      supportDb.execute(sql`delete from support_desk.inquiries where false`)
    ).rejects.toThrow();
    await expect(
      supportDb.execute(sql`update support_desk.entries set body=body where false`)
    ).rejects.toThrow();
    const live = crypto.randomUUID(),
      expired = crypto.randomUUID();
    await expect(
      supportDb.transaction(async (tx) => {
        await tx.execute(
          sql`insert into support_desk.limits values (${live},1,now()+interval '1 hour'),(${expired},1,now()-interval '1 hour')`
        );
        const removed = await tx.execute(
          sql`delete from support_desk.limits where bucket in (${live},${expired}) returning bucket`
        );
        expect(Array.from(removed)).toEqual([{ bucket: expired }]);
        throw new Error("QA_ROLLBACK");
      })
    ).rejects.toThrow("QA_ROLLBACK");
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
    expect(JSON.parse(open(String(r?.sender))).privacyNotice).toBe(INQUIRY_NOTICE_VERSION);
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
  it("gestiona permisos, filtros, notas privadas y una respuesta explícita sin duplicar", async () => {
    const idKey = crypto.randomUUID();
    const [reference, other] = await Promise.all([
      receive("contacto", idKey, data, crypto.randomUUID()),
      receive("contacto", crypto.randomUUID(), data, crypto.randomUUID()),
    ]);
    expect(reference).not.toBe(other);
    const [record] = await db.execute<{ id: string }>(
      sql`select id from support_desk.inquiries where request_key=${idKey}`
    );
    const id = record!.id;
    const form = (values: Record<string, string>) => {
      const f = new FormData();
      for (const [key, value] of Object.entries(values)) f.set(key, value);
      return f;
    };
    access.mockRejectedValueOnce(new Error("denied"));
    await expect(searchInbox(form({ q: reference }))).rejects.toThrow("denied");
    access.mockResolvedValue({ authUserId: crypto.randomUUID() });
    expect(
      (await searchInbox(form({ q: reference, source: "contacto", unread: "true" }))).rows
    ).toHaveLength(1);
    await manageInquiry(id, form({ status: "En atención", priority: "Alta" }));
    expect((await searchInbox(form({ q: reference, unread: "true" }))).rows).toHaveLength(0);
    expect((await searchInbox(form({ q: reference, priority: "Alta" }))).rows).toHaveLength(1);
    const note = form({ key: crypto.randomUUID(), body: "Solo para el operador" });
    await addNote(id, note);
    await addNote(id, note);
    const reply = form({ key: crypto.randomUUID(), body: "Respuesta aislada" });
    vi.stubEnv("SUPPORT_EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "synthetic");
    await Promise.all([queueReply(id, reply), queueReply(id, reply)]);
    const [counts] = await db.execute(
      sql`select count(*) filter(where kind='note')::int notes,count(*) filter(where kind='reply')::int replies from support_desk.entries where inquiry_id=${id}`
    );
    expect(counts).toMatchObject({ notes: 1, replies: 1 });
    const [job] = await db.execute<{ id: string }>(
      sql`update support_desk.outbox set attempts=6,status='failed' where inquiry_id=${id} and kind='reply' returning id`
    );
    await retryJob(job!.id);
    await retryJob(job!.id);
    const [retry] = await db.execute(
      sql`select manual_retries,attempts,status from support_desk.outbox where id=${job!.id}`
    );
    expect(retry).toMatchObject({ manual_retries: 1, attempts: 6, status: "pending" });
  });
  it("recupera un arrendamiento, respeta retry_after y conserva evidencia del rebote", async () => {
    const key = crypto.randomUUID();
    await receive("contacto", key, data, crypto.randomUUID());
    const [row] = await db.execute<{ id: string }>(
      sql`select id from support_desk.inquiries where request_key=${key}`
    );
    const id = row!.id;
    const [job] = await db.execute<{ id: string }>(
      sql`update support_desk.outbox set attempts=1,status='processing',lease=gen_random_uuid(),due_at=now()-interval '1 second' where inquiry_id=${id} and kind='telegram' returning id`
    );
    await db.execute(
      sql`insert into support_desk.attempts(job_id,number,outcome) values(${job!.id},1,'processing')`
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("https://api.telegram.org/"))
          return Response.json({ ok: false, parameters: { retry_after: 600 } }, { status: 429 });
        if (url === "https://api.resend.com/emails")
          return Response.json({
            id: new Headers(init?.headers).get("Idempotency-Key")?.slice(8),
          });
        return Response.json({ last_event: "bounced" });
      })
    );
    await dispatchSupport();
    const [retried] = await db.execute(
      sql`select attempts,status,due_at>=now()+interval '590 seconds' as delayed from support_desk.outbox where id=${job!.id}`
    );
    expect(retried).toMatchObject({ attempts: 2, status: "pending", delayed: true });
    const [expired] = await db.execute(
      sql`select outcome from support_desk.attempts where job_id=${job!.id} and number=1`
    );
    expect(expired?.outcome).toBe("lease_expired");
    await db.execute(
      sql`update support_desk.outbox set due_at=now() where inquiry_id=${id} and kind='ack'`
    );
    await reconcileSupportMail();
    const [mail] = await db.execute(
      sql`select status from support_desk.outbox where inquiry_id=${id} and kind='ack'`
    );
    expect(mail?.status).toBe("bounced");
  });
  it("correlaciona solo correo de soporte y conserva estados ante carreras y repeticiones", async () => {
    const provider = crypto.randomUUID();
    const request = (type: string) => ({
      type: "email." + type,
      created_at: new Date().toISOString(),
      data: { email_id: provider, tags: { module: "support" }, to: ["private@example.invalid"] },
    });
    expect(await recordMailEvent("early", request("sent"))).toBe(503);
    expect(
      await recordMailEvent("other", { ...request("sent"), data: { email_id: provider } })
    ).toBe(204);
    const ref = await receive("contacto", crypto.randomUUID(), data, crypto.randomUUID());
    const [job] = await db.execute<{ id: string }>(
      sql`update support_desk.outbox set status='accepted',provider_id=${provider} where kind='ack' and inquiry_id=(select id from support_desk.inquiries where reference=${ref}) returning id`
    );
    for (const type of [
      "sent",
      "delivery_delayed",
      "delivered",
      "failed",
      "bounced",
      "complained",
    ]) {
      const event = request(type);
      await Promise.all([recordMailEvent(type, event), recordMailEvent(type, event)]);
      expect(
        (
          await db.execute(
            sql`select ${mailStatus} as state from support_desk.outbox o where id=${job!.id}`
          )
        )[0]?.state
      ).toBe(type);
    }
    await recordMailEvent("late", request("sent"));
    expect(
      (
        await db.execute(
          sql`select ${mailStatus} as state from support_desk.outbox o where id=${job!.id}`
        )
      )[0]?.state
    ).toBe("complained");
    expect(
      (
        await db.execute(
          sql`select count(*)::int n from support_desk.mail_events where job_id=${job!.id}`
        )
      )[0]?.n
    ).toBe(7);
  });
});
