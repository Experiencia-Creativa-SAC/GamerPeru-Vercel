import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
