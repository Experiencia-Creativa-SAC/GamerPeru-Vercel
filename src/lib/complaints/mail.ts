import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import type { EmailProvider } from "@/lib/email/types";
import { getEmailConfig } from "@/lib/email/config";
import { ResendProvider } from "@/lib/email/resend-provider";
import type { CaseAction } from "./contract";
import { receiptFrom, type IntakeRow } from "./intake";
import { escapeHtml, receiptText } from "./receipt";
import { unseal } from "./seal";

type Claim = {
  id: string;
  intake_id: string;
  history_id: string | null;
  kind: "constancia" | "respuesta";
  attempts: number;
};
type Evidence = {
  providerId: string;
  eventId: string;
  date: string;
  state: "entregado" | "fallido" | "demorado";
};
type Recipient = { email: string; body: string; subject: string; replyTo: string };

export async function claimComplaintMail() {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`DELETE FROM complaints_book.rate_buckets WHERE expires_at < clock_timestamp()`
    );
    await tx.execute(
      sql`DELETE FROM complaints_book.mail_signals WHERE received_at < clock_timestamp()-interval '7 days'`
    );
    await tx.execute(sql`UPDATE complaints_book.mail SET state='revision'
      WHERE state IN ('enviando','pendiente') AND resume_at<=clock_timestamp()
        AND first_attempt_at <= clock_timestamp()-interval '23 hours'`);
    return tx.execute<Claim>(sql`WITH due AS (
      SELECT id FROM complaints_book.mail WHERE state IN ('enviando','pendiente')
        AND resume_at<=clock_timestamp() ORDER BY resume_at LIMIT 5 FOR UPDATE SKIP LOCKED
    ) UPDATE complaints_book.mail m
      SET state='enviando', attempts=attempts+1, first_attempt_at=COALESCE(first_attempt_at,clock_timestamp()),
          resume_at=clock_timestamp()+interval '3 minutes'
      FROM due WHERE m.id=due.id RETURNING m.id,m.intake_id,m.history_id,m.kind,m.attempts`);
  });
}

async function messageFor(mail: Claim): Promise<Recipient> {
  const [row] = await db.execute<IntakeRow & { ciphertext: string | null }>(sql`SELECT
    i.id,i.year,i.number,i.registered_at::text,i.due_on::text,i.kind,i.original_ciphertext,h.ciphertext
    FROM complaints_book.intakes i LEFT JOIN complaints_book.history h ON h.id=${mail.history_id}
    WHERE i.id=${mail.intake_id}`);
  if (!row) throw new Error("Hoja no encontrada");
  const receipt = await receiptFrom(row);
  const contact = receipt.original.representative ?? receipt.original.consumer;
  const replyTo = receipt.provider.email;
  if (mail.kind === "constancia") {
    return {
      email: contact.email,
      replyTo,
      subject: "Constancia de reclamación de Gamer Perú",
      body: receiptText(receipt),
    };
  }
  if (!row.ciphertext || !mail.history_id) throw new Error("Respuesta no encontrada");
  const response = await unseal<CaseAction>(row.ciphertext, mail.history_id);
  if (response.action !== "respuesta") throw new Error("Respuesta inválida");
  return {
    email: contact.email,
    replyTo,
    subject: "Respuesta del Libro de Reclamaciones de Gamer Perú",
    body:
      "Hoja " +
      receipt.folio +
      "\n\n" +
      response.text +
      "\n\n" +
      response.signature +
      "\n" +
      receipt.provider.name,
  };
}

export async function sendClaimedComplaintMail(mail: Claim, testProvider?: EmailProvider) {
  const config = getEmailConfig();
  if (!config && !testProvider) return "no_config";
  const data = await messageFor(mail);
  const provider =
    testProvider ??
    new ResendProvider({ apiKey: config!.apiKey, from: config!.from, replyTo: data.replyTo });
  const result = await provider.send({
    to: data.email,
    subject: data.subject,
    text: data.body,
    html: '<pre style="white-space:pre-wrap;font:inherit">' + escapeHtml(data.body) + "</pre>",
    idempotencyKey: "complaints/" + mail.id,
    tags: { category: "complaints_book" },
  });
  const state = result.ok
    ? result.messageId
      ? "aceptado"
      : "revision"
    : result.permanent
      ? "fallido"
      : mail.attempts >= 6
        ? "revision"
        : "pendiente";
  const providerId = result.ok ? result.messageId : null;
  await db.execute(sql`UPDATE complaints_book.mail SET state=${state},provider_id=${providerId},
      resume_at=clock_timestamp()+(LEAST(60,POWER(2, attempts))::integer * interval '1 minute')
    WHERE id=${mail.id} AND attempts=${mail.attempts} AND state='enviando'`);
  if (providerId) await reconcileComplaintMail(providerId);
  return state;
}

export async function recordComplaintMailEvidence(evidence: Evidence) {
  await db.execute(sql`INSERT INTO complaints_book.mail_signals (event_id,provider_id,event_at,state)
    VALUES (${evidence.eventId},${evidence.providerId},${evidence.date}::timestamptz,${evidence.state})
    ON CONFLICT (event_id) DO NOTHING`);
  await reconcileComplaintMail(evidence.providerId);
}

async function reconcileComplaintMail(providerId: string) {
  await db.transaction(async (tx) => {
    const [mail] = await tx.execute<{
      id: string;
      intake_id: string;
      kind: Claim["kind"];
      state: string;
    }>(sql`
      SELECT id,intake_id,kind,state FROM complaints_book.mail WHERE provider_id=${providerId} FOR UPDATE`);
    if (!mail || mail.state === "entregado") return;
    const [signal] = await tx.execute<{
      event_id: string;
      event_at: string;
      state: Evidence["state"];
    }>(sql`SELECT event_id,event_at::text,state
      FROM complaints_book.mail_signals WHERE provider_id=${providerId}::uuid
      ORDER BY (state='entregado') DESC, event_at DESC,event_id DESC LIMIT 1`);
    if (!signal) return;
    const [updated] = await tx.execute(sql`UPDATE complaints_book.mail SET state=${signal.state},
       delivery_at=CASE WHEN ${signal.state}='entregado' THEN ${signal.event_at}::timestamptz ELSE NULL END,
       delivery_event_at=${signal.event_at}::timestamptz, delivery_event_id=${signal.event_id}
      WHERE id=${mail.id} AND (delivery_event_at IS NULL OR delivery_event_at<${signal.event_at}::timestamptz OR
        (${signal.state}='entregado' AND state<>'entregado'))
      RETURNING id`);
    if (!updated) return;
    if (mail.kind === "respuesta" && signal.state === "entregado") {
      await tx.execute(sql`UPDATE complaints_book.cases SET state='respondida',
        notified_at=LEAST(notified_at,${signal.event_at}::timestamptz),revision=revision+1
        WHERE intake_id=${mail.intake_id}`);
    }
    await tx.insert(auditEvents).values({
      actorType: "SYSTEM",
      actorId: "complaints_mail",
      action: "complaints.mail_" + signal.state,
      targetType: "complaint",
      targetId: mail.intake_id,
      metadata: { kind: mail.kind },
    });
  });
}
