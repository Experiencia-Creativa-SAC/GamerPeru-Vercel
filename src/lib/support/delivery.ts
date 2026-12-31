import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ResendProvider } from "@/lib/email/resend-provider";
import { open } from "./private-data";
import { buildInquiryEmail } from "./inquiry-email";

export function telegramReady() {
  return (
    process.env.TELEGRAM_NOTIFICATIONS_ENABLED === "true" &&
    /^\d+$/.test(process.env.TELEGRAM_CHAT_ID ?? "") &&
    Boolean(process.env.TELEGRAM_BOT_TOKEN)
  );
}
export function mailReady() {
  return process.env.SUPPORT_EMAIL_ENABLED === "true" && Boolean(process.env.RESEND_API_KEY);
}
type Job = {
  id: string;
  kind: string;
  attempts: number;
  manual_retries: number;
  lease: string;
  reference: string;
  source: string;
  topic: string;
  sender: string;
  body: string;
  created_at: string;
  inquiry_id: string;
  job_date: string;
  first_attempt: string | null;
};
type Result = {
  status: "accepted" | "failed" | "pending" | "cancelled";
  code?: string;
  provider?: string | null;
  delay?: number;
};
async function send(job: Job): Promise<Result> {
  if (job.kind === "telegram" || job.kind === "test") {
    if (!telegramReady()) return { status: "cancelled", code: "disabled" };
    const [prefs] = await db.execute(
      sql`select telegram, ${job.source ?? ""}=any(sources) as selected from support_desk.preferences`
    );
    if (job.kind !== "test" && !(prefs?.telegram && prefs.selected))
      return { status: "cancelled", code: "disabled" };
    const date = new Intl.DateTimeFormat("es-PE", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Lima",
    }).format(new Date(job.job_date));
    const text =
      job.kind === "test"
        ? "GamerPerú · Prueba de notificaciones"
        : `GamerPerú · Nueva consulta\n${job.reference}\nOrigen: ${job.source}\nTema: ${job.topic}\n${date}`;
    const url =
      "https://gamerperu.com/admin/consultas" + (job.kind === "test" ? "" : "/" + job.inquiry_id);
    const response = await fetch(
      "https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID,
          text,
          reply_markup: { inline_keyboard: [[{ text: "Abrir en GamerPerú", url }]] },
        }),
      }
    );
    const data = (await response.json()) as {
      ok?: boolean;
      result?: { message_id: number };
      parameters?: { retry_after: number };
    };
    if (response.ok && data.ok)
      return { status: "accepted", provider: String(data.result?.message_id) };
    return {
      status: response.status === 429 || response.status >= 500 ? "pending" : "failed",
      code: "telegram_" + response.status,
      delay: data.parameters?.retry_after,
    };
  }
  if (!mailReady()) return { status: "cancelled", code: "disabled" };
  if (job.kind === "ack") {
    const [prefs] = await db.execute(sql`select acknowledgement from support_desk.preferences`);
    if (!prefs?.acknowledgement) return { status: "cancelled", code: "disabled" };
  }
  const provider = new ResendProvider({
    apiKey: process.env.RESEND_API_KEY!,
    from: "GamerPerú <notificaciones@email.gamerperu.com>",
    replyTo: "contacto@xpcreativa.com",
  });
  const subject = "GamerPerú · " + job.reference;
  const { email } = JSON.parse(open(job.sender)) as { email: string };
  const content = buildInquiryEmail(subject, [
    {
      label: job.kind === "reply" ? "Respuesta" : "Consulta recibida",
      value: job.kind === "reply" ? open(job.body) : "Nuestro equipo revisará tu consulta.",
    },
  ]);
  const result = await provider.send({
    to: email,
    subject,
    ...content,
    idempotencyKey: "support/" + job.id,
  });
  return result.ok
    ? { status: "accepted", provider: result.messageId }
    : { status: result.permanent ? "failed" : "pending", code: "resend_rejected" };
}

export async function dispatchSupport() {
  await db.execute(sql`delete from support_desk.limits where expires_at<now()`);
  if (!mailReady() && !telegramReady()) return 0;
  let processed = 0;
  for (let n = 0; n < 8; n++) {
    const job = await db.transaction(async (tx) => {
      const [j] =
        await tx.execute<Job>(sql`with candidate as (select id from support_desk.outbox where status in ('pending','processing') and due_at<=now()
   and ((kind in ('telegram','test') and ${telegramReady()}) or (kind in ('ack','reply') and ${mailReady()}))
   order by due_at for update skip locked limit 1), claimed as (
   update support_desk.outbox o set status='processing', attempts=attempts+1,lease=gen_random_uuid(),due_at=now()+interval '2 minutes'
   from candidate where o.id=candidate.id returning o.*)
   select c.*,c.created_at as job_date,(select min(started_at) from support_desk.attempts where job_id=c.id) as first_attempt,i.reference,i.topic,i.source,i.sender,e.body from claimed c left join support_desk.inquiries i on i.id=c.inquiry_id
   left join support_desk.entries e on e.id=c.entry_id and e.kind='reply' and e.inquiry_id=c.inquiry_id`);
      if (j) {
        await tx.execute(
          sql`update support_desk.attempts set ended_at=now(),outcome='lease_expired' where job_id=${j.id} and ended_at is null`
        );
        await tx.execute(
          sql`insert into support_desk.attempts(job_id,number,outcome) values(${j.id},${j.attempts},'processing')`
        );
      }
      return j;
    });
    if (!job) break;
    let result: Result;
    try {
      if (
        (job.kind === "ack" || job.kind === "reply") &&
        job.first_attempt &&
        Date.now() - new Date(job.first_attempt).getTime() >= 23 * 3600000
      ) {
        result = { status: "failed", code: "review_provider_before_retry" };
      } else
        result =
          job.attempts > 6 + job.manual_retries
            ? { status: "failed", code: "attempt_limit" }
            : await send(job);
    } catch {
      result = { status: "pending", code: "provider_unavailable" };
    }
    if (result.status === "pending" && job.attempts >= 6 + job.manual_retries)
      result.status = "failed";
    const delay = Math.max(60 * 2 ** Math.min(job.attempts, 6), Number(result.delay) || 0);
    await db.transaction(async (tx) => {
      const changed = await tx.execute(
        sql`update support_desk.outbox set status=${result.status},lease=null,error_code=${result.code ?? null},provider_id=${result.provider ?? null},sent_at=case when ${result.status}='accepted' then now() end,due_at=now()+${delay}*interval '1 second' where id=${job.id} and lease=${job.lease} returning id`
      );
      if (!changed.length) return;
      await tx.execute(
        sql`update support_desk.attempts set ended_at=now(),outcome=${result.code ?? result.status} where job_id=${job.id} and number=${job.attempts}`
      );
      if (job.kind === "reply" && result.status === "accepted")
        await tx.execute(
          sql`update support_desk.inquiries set first_response_at=coalesce(first_response_at,now()),status=case when status in ('Nueva','En atención') then 'Respondida' else status end,touched_at=now() where id=${job.inquiry_id}`
        );
    });
    processed++;
  }
  return processed;
}

// Verify delivery with Resend's authenticated retrieval API. Acceptance alone is never delivery.
export async function reconcileSupportMail() {
  if (!mailReady()) return;
  const rows = await db.execute<{
    id: string;
    provider_id: string;
  }>(sql`with batch as(select id from support_desk.outbox where kind in ('reply','ack') and status='accepted' and provider_id is not null and due_at<=now() and sent_at>now()-interval '7 days' order by due_at for update skip locked limit 8)
 update support_desk.outbox o set due_at=now()+interval '30 minutes' from batch where batch.id=o.id returning o.id,o.provider_id`);
  for (const row of rows) {
    const response = await fetch(
      "https://api.resend.com/emails/" + encodeURIComponent(row.provider_id),
      {
        headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY },
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      }
    );
    if (!response.ok) continue;
    const { last_event } = (await response.json()) as { last_event?: string };
    const status =
      last_event === "delivered"
        ? "delivered"
        : last_event === "bounced"
          ? "bounced"
          : last_event === "failed"
            ? "failed"
            : null;
    if (status)
      await db.execute(
        sql`update support_desk.outbox set status=${status} where id=${row.id} and status='accepted'`
      );
  }
}
