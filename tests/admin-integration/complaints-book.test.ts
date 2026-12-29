import { createHmac, randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as acceptDelivery } from "@/app/api/libro-de-reclamaciones/entrega/route";
import { ResendProvider } from "@/lib/email/resend-provider";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { registerComplaint } from "@/lib/complaints/intake";
import {
  changeComplaint,
  complaintExport,
  complaintList,
  readComplaint,
} from "@/lib/complaints/admin-service";
import {
  claimComplaintMail,
  enqueueComplaintDeadlineAlerts,
  recordComplaintMailEvidence,
  sendClaimedComplaintMail,
} from "@/lib/complaints/mail";
import { fixtureProvider, originalFixture } from "../fixtures/complaints-book";

const client = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 4 });
const actor = randomUUID();
const namespace = randomUUID().slice(0, 8);
let createdId: string;
const make = (name: string) => ({
  original: originalFixture(namespace + "-" + name),
  provider: fixtureProvider,
  requestKey: randomUUID(),
  clientAddress: namespace,
});

beforeAll(() => {
  vi.stubEnv("GP_COMPLAINTS_KEY_V1", "bd".repeat(64));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await client.end();
});

describe("Libro de Reclamaciones en PostgreSQL aislado", () => {
  it("asigna correlativos únicos, conserva un solo original por reintento y no devuelve copias mediante otro intento", async () => {
    const first = make("alpha"),
      second = make("beta");
    const result = await Promise.all([
      registerComplaint(first),
      registerComplaint(first),
      registerComplaint(second),
    ]);
    expect(result.every((x) => x.status === "registered")).toBe(true);
    if (
      result[0]?.status !== "registered" ||
      result[1]?.status !== "registered" ||
      result[2]?.status !== "registered"
    )
      throw new Error("No se registraron las hojas");
    expect(result[0].receipt).toEqual(result[1].receipt);
    expect(result[0].receipt.folio).not.toBe(result[2].receipt.folio);
    const numbers = [result[0].receipt.folio, result[2].receipt.folio]
      .map((x) => Number(x.split("-")[1]))
      .sort((a, b) => a - b);
    expect(numbers[1]! - numbers[0]!).toBe(1);
    expect(await registerComplaint({ ...first, requestKey: randomUUID() })).toEqual({
      status: "duplicate",
    });
    expect(
      await registerComplaint({ ...first, original: { ...first.original, detail: "Otro texto" } })
    ).toEqual({ status: "conflict" });
    const { rows } = await complaintList({ folio: result[0].receipt.folio, state: "", page: 1 });
    expect(rows).toHaveLength(1);
    createdId = rows[0]!.id;
    const [stored] = await client<
      { original_ciphertext: string }[]
    >`SELECT original_ciphertext FROM complaints_book.intakes WHERE id=${createdId}`;
    expect(stored?.original_ciphertext).not.toContain(first.original.detail);
    const [audit] = await client<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM audit_events WHERE target_id=${createdId} AND action='complaints.registered'`;
    expect(audit?.count).toBe(1);
  });
  it("niega lectura a los roles API con RLS y protege originales incluso del dueño mediante trigger", async () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      await expect(
        client.begin(async (tx) => {
          await tx`SET LOCAL ROLE ${tx(role)}`;
          await tx`SELECT original_ciphertext FROM complaints_book.intakes`;
        })
      ).rejects.toMatchObject({ code: "42501" });
    }
    await expect(
      client`UPDATE complaints_book.intakes SET kind='queja' WHERE id=${createdId}`
    ).rejects.toMatchObject({ code: "23000" });
    await expect(
      client`DELETE FROM complaints_book.intakes WHERE id=${createdId}`
    ).rejects.toMatchObject({ code: "23000" });
  });
  it("registra respuestas y evidencias idempotentes, y diferencia aceptación de entrega", async () => {
    const response = {
      action: "respuesta",
      text: "Respuesta sintética",
      signature: "Equipo de prueba",
      sendEmail: true,
    } as const;
    const op = randomUUID();
    const saved = await Promise.all([
      changeComplaint(createdId, 0, op, actor, response),
      changeComplaint(createdId, 0, op, actor, response),
    ]);
    expect(saved).toEqual(["saved", "saved"]);
    expect(
      await changeComplaint(createdId, 0, randomUUID(), actor, {
        action: "observacion",
        note: "Otra pestaña",
      })
    ).toBe("stale");
    const claimed = await claimComplaintMail();
    const mail = claimed.find((item) => item.intake_id === createdId && item.kind === "respuesta");
    expect(mail).toBeDefined();
    const providerId = randomUUID();
    const send = vi.fn(async () => ({ ok: true as const, messageId: providerId }));
    const evidence = {
      providerId,
      eventId: randomUUID(),
      date: new Date().toISOString(),
      state: "entregado" as const,
    };
    await recordComplaintMailEvidence({ ...evidence, eventId: randomUUID(), state: "demorado" });
    expect(await sendClaimedComplaintMail(mail!, { name: "QA", send })).toBe("aceptado");
    expect((await readComplaint(createdId))?.state).toBe("en_atencion");
    await recordComplaintMailEvidence(evidence);
    await recordComplaintMailEvidence(evidence);
    await recordComplaintMailEvidence({ ...evidence, eventId: randomUUID(), state: "fallido" });
    const result = await readComplaint(createdId);
    expect(result?.state).toBe("respondida");
    expect(result?.history.filter((x) => x.action === "respuesta")).toHaveLength(1);
    expect(result?.mail.find((x) => x.kind === "respuesta")?.delivery_event_id).toBe(
      evidence.eventId
    );
    expect(send).toHaveBeenCalledTimes(1);
    const exported = await complaintExport("2020-01-01", "2099-01-01", actor);
    expect(exported?.some((x) => x.id === createdId)).toBe(true);
  });
  it("mantiene el idempotency key, concilia un rebote firmado y emite avisos sin datos del consumidor", async () => {
    vi.stubEnv("GP_COMPLAINTS_NOTICE_EMAIL", "operator@example.test");
    const hookKey = Buffer.alloc(32, 13);
    vi.stubEnv("GP_COMPLAINTS_WEBHOOK_SECRET", "whsec_" + hookKey.toString("base64"));
    const input = make("alertas");
    const result = await registerComplaint(input);
    if (result.status !== "registered") throw new Error("No se registró el expediente sintético");
    const { rows } = await complaintList({ folio: result.receipt.folio, state: "", page: 1 });
    const id = rows[0]!.id;
    expect(rows[0]!.alert).toBe("Nueva");
    await registerComplaint(input);
    const [pending] = await client<{ count: number; protected: boolean }[]>`
      SELECT count(*)::int AS count, bool_and(notice_recipient NOT LIKE '%@%') AS protected
      FROM complaints_book.mail WHERE intake_id=${id} AND kind='aviso_nueva'`;
    expect(pending).toEqual({ count: 1, protected: true });

    const deliveredId = randomUUID();
    const payloads: { key: string | null; body: string }[] = [];
    const provider = new ResendProvider(
      { apiKey: "mock", from: "Libro <from@example.test>" },
      async (_url, options) => {
        payloads.push({
          key: new Headers(options.headers).get("Idempotency-Key"),
          body: String(options.body),
        });
        return payloads.length === 1
          ? Response.json({ name: "rate_limit_exceeded" }, { status: 429 })
          : Response.json({ id: deliveredId }, { status: 201 });
      }
    );
    const first = (await claimComplaintMail()).find(
      (mail) => mail.intake_id === id && mail.kind === "aviso_nueva"
    );
    expect(first).toBeDefined();
    expect(await sendClaimedComplaintMail(first!, provider)).toBe("pendiente");
    await client`UPDATE complaints_book.mail SET resume_at=now() WHERE id=${first!.id}`;
    const second = (await claimComplaintMail()).find((mail) => mail.id === first!.id);
    expect(second?.attempts).toBe(2);
    expect(await sendClaimedComplaintMail(second!, provider)).toBe("aceptado");
    expect(await sendClaimedComplaintMail(first!, provider)).toBe("stale");
    expect(await sendClaimedComplaintMail(second!, provider)).toBe("stale");
    expect(payloads).toHaveLength(2);
    expect(payloads[1]).toEqual(payloads[0]);
    expect(JSON.parse(payloads[0]!.body).to).toEqual(["operator@example.test"]);
    expect(payloads[0]!.body).not.toContain(input.original.consumer.email);
    expect(payloads[0]!.body).not.toContain(input.original.detail);
    expect(payloads[0]!.body).not.toContain(result.receipt.folio);

    const eventId = "msg_" + randomUUID().replaceAll("-", "");
    const date = new Date();
    const body = JSON.stringify({
      type: "email.bounced",
      created_at: date.toISOString(),
      data: {
        email_id: deliveredId,
        to: ["operator@example.test"],
        tags: { category: "complaints_book" },
      },
    });
    const timestamp = String(Math.floor(date.getTime() / 1000));
    const signed = createHmac("sha256", hookKey)
      .update(eventId + "." + timestamp + "." + body)
      .digest("base64");
    const webhook = (payload: string) =>
      acceptDelivery(
        new Request("https://example.test/api/libro-de-reclamaciones/entrega", {
          method: "POST",
          body: payload,
          headers: {
            "svix-id": eventId,
            "svix-timestamp": timestamp,
            "svix-signature": "v1," + signed,
          },
        })
      );
    expect((await webhook(body + " ")).status).toBe(403);
    expect((await webhook(body)).status).toBe(204);
    expect((await webhook(body)).status).toBe(204);
    expect((await readComplaint(id))?.mail.find((mail) => mail.kind === "aviso_nueva")?.state).toBe(
      "fallido"
    );
    expect((await readComplaint(id))?.state).toBe("recibida");
    const [audit] = await client<{ count: number }[]>`
      SELECT count(*)::int AS count FROM audit_events WHERE target_id=${id} AND action='complaints.mail_fallido'`;
    expect(audit?.count).toBe(1);

    const dueDate = new Date(result.receipt.dueOn + "T12:00:00-05:00");
    await Promise.all([
      enqueueComplaintDeadlineAlerts(dueDate),
      enqueueComplaintDeadlineAlerts(dueDate),
    ]);
    const [reminder] = await client<{ count: number }[]>`
      SELECT count(*)::int AS count FROM complaints_book.mail WHERE intake_id=${id} AND kind='aviso_vencimiento'`;
    expect(reminder?.count).toBe(1);
    const [responseReminder] = await client<{ count: number }[]>`
      SELECT count(*)::int AS count FROM complaints_book.mail WHERE intake_id=${createdId} AND kind='aviso_vencimiento'`;
    expect(responseReminder?.count).toBe(0);
    vi.stubEnv("GP_COMPLAINTS_NOTICE_EMAIL", "");
  });
  it("incorpora una hoja de respaldo con fecha y folio originales sin contar el plazo desde la importación", async () => {
    const input = make("back");
    const backup = {
      ...input,
      receivedAt: new Date("2026-12-24T21:00:00Z"),
      backup: { folio: "FIS-" + namespace, actorId: actor },
    };
    const result = await registerComplaint(backup);
    expect(result.status).toBe("registered");
    if (result.status !== "registered") return;
    expect(result.receipt.dueOn).toBe("2027-01-18");
    expect(await registerComplaint({ ...backup, requestKey: randomUUID() })).toEqual({
      status: "duplicate",
    });
  });
});
