import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { addPeruvianBusinessDays, peruDate, retentionDate } from "./calendar";
import { complaintHolidays, complaintNoticeEmail } from "./config";
import type { ComplaintOriginal, ComplaintProvider, Receipt } from "./contract";
import { digest, seal, unseal } from "./seal";

export type StoredOriginal = Pick<Receipt, "original" | "provider"> & { backupFolio?: string };
export type IntakeRow = {
  id: string;
  year: number;
  number: number;
  registered_at: string;
  due_on: string;
  kind: ComplaintOriginal["kind"];
  original_ciphertext: string;
  payload_hash: string;
};

export function folio(year: number, number: number) {
  return String(year) + "-" + String(number).padStart(6, "0");
}

export async function receiptFrom(row: IntakeRow): Promise<Receipt> {
  const data = await unseal<StoredOriginal>(row.original_ciphertext, row.id);
  return {
    original: data.original,
    provider: data.provider,
    folio: folio(row.year, row.number),
    registeredAt: new Date(row.registered_at).toISOString(),
    dueOn: row.due_on,
  };
}

type IntakeResult =
  { status: "registered"; receipt: Receipt } | { status: "duplicate" | "conflict" | "limited" };

export async function registerComplaint(input: {
  original: ComplaintOriginal;
  provider: ComplaintProvider;
  requestKey: string;
  clientAddress: string;
  receivedAt?: Date;
  backup?: { folio: string; actorId: string };
}): Promise<IntakeResult> {
  const received = input.receivedAt ?? new Date();
  const registeredAt = received.toISOString();
  const day = peruDate(received);
  const year = Number(day.slice(0, 4));
  const dueOn = addPeruvianBusinessDays(day, 15, complaintHolidays());
  const id = crypto.randomUUID();
  const contact = input.original.representative ?? input.original.consumer;
  const hour = Math.floor(Date.now() / 3_600_000);
  const expiry = new Date((hour + 1) * 3_600_000).toISOString();
  const [requestHash, payloadHash, clientHash, contactHash, recipientHash, sealed] =
    await Promise.all([
      digest("request", input.requestKey),
      digest(
        "payload",
        JSON.stringify({ original: input.original, backup: input.backup?.folio ?? null })
      ),
      digest("rate-ip-" + hour, input.clientAddress),
      digest("rate-contact-" + hour, contact.documentNumber),
      digest("rate-email-" + hour, contact.email.toLowerCase()),
      seal(
        { original: input.original, provider: input.provider, backupFolio: input.backup?.folio },
        id
      ),
    ]);

  const noticeEmail = complaintNoticeEmail();
  const noticeId = crypto.randomUUID();
  const noticeRecipient = noticeEmail ? await seal(noticeEmail, noticeId) : null;

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7, hashtext(${requestHash}))`);
    const [previous] = await tx.execute<IntakeRow>(sql`
      SELECT id, year, number, registered_at::text, due_on::text, kind, original_ciphertext, payload_hash
      FROM complaints_book.intakes WHERE request_key_hash = ${requestHash}
    `);
    if (previous)
      return previous.payload_hash === payloadHash
        ? { row: previous }
        : { status: "conflict" as const };
    await tx.execute(sql`SELECT pg_advisory_xact_lock(8, hashtext(${payloadHash}))`);
    if (!input.backup) {
      const [duplicate] = await tx.execute(sql`
        SELECT 1 FROM complaints_book.intakes WHERE payload_hash = ${payloadHash}
          AND registered_at >= clock_timestamp() - interval '30 minutes' LIMIT 1
      `);
      if (duplicate) return { status: "duplicate" as const };
      const limits: [string, number][] = [
        [clientHash, 20],
        [contactHash, 5],
      ];
      if (input.original.sendCopy) limits.push([recipientHash, 5]);
      for (const [key, max] of limits) {
        const [bucket] = await tx.execute<{ hits: number }>(sql`
          INSERT INTO complaints_book.rate_buckets VALUES (${key}, ${expiry}::timestamptz, 1)
          ON CONFLICT (id) DO UPDATE SET hits=LEAST(100, complaints_book.rate_buckets.hits + 1)
          RETURNING hits
        `);
        if (bucket && bucket.hits > max) return { status: "limited" as const };
      }
    } else {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(9, hashtext(${input.backup.folio}))`);
      const [previousBackup] = await tx.execute(sql`
        SELECT 1 FROM complaints_book.intakes WHERE backup_folio = ${input.backup.folio}
      `);
      if (previousBackup) return { status: "duplicate" as const };
    }
    const [sequence] = await tx.execute<{ last_number: number }>(sql`
      INSERT INTO complaints_book.counter VALUES (${year},1)
      ON CONFLICT (year) DO UPDATE SET last_number=complaints_book.counter.last_number + 1
      RETURNING last_number
    `);
    if (!sequence) throw new Error("Correlativo no disponible");
    await tx.execute(sql`
      INSERT INTO complaints_book.intakes
        (id,year,number,registered_at,due_on,retain_until,kind,request_key_hash,payload_hash,original_ciphertext,backup_folio)
      VALUES (${id},${year},${sequence.last_number},${registeredAt}::timestamptz,${dueOn}::date,${retentionDate(day)}::date,
        ${input.original.kind},${requestHash},${payloadHash},${sealed},${input.backup?.folio ?? null})
    `);
    await tx.execute(sql`INSERT INTO complaints_book.cases (intake_id) VALUES (${id})`);
    if (input.original.sendCopy)
      await tx.execute(sql`
      INSERT INTO complaints_book.mail (id,intake_id,kind) VALUES (${crypto.randomUUID()},${id},'constancia')
    `);
    if (noticeRecipient)
      await tx.execute(sql`INSERT INTO complaints_book.mail (id,intake_id,kind,notice_recipient)
        VALUES (${noticeId},${id},'aviso_nueva',${noticeRecipient})`);
    await tx.insert(auditEvents).values({
      action: input.backup ? "complaints.backup_imported" : "complaints.registered",
      actorType: input.backup ? "ADMIN" : "SYSTEM",
      actorId: input.backup?.actorId ?? "complaints_intake",
      targetType: "complaint",
      targetId: id,
    });
    return {
      row: {
        id,
        year,
        number: sequence.last_number,
        registered_at: registeredAt,
        due_on: dueOn,
        kind: input.original.kind,
        original_ciphertext: sealed,
        payload_hash: payloadHash,
      },
    };
  });
  if (!result.row) return { status: result.status };
  return { status: "registered", receipt: await receiptFrom(result.row) };
}
