import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { supportDb as db } from "@/lib/support/database";

const mailEvent = z.object({
  type: z.enum([
    "email.sent",
    "email.delivery_delayed",
    "email.delivered",
    "email.bounced",
    "email.complained",
    "email.failed",
  ]),
  created_at: z.string().datetime({ offset: true }),
  data: z.object({ email_id: z.string().uuid(), tags: z.unknown().optional() }),
});

export function validSignature(headers: Headers, body: Buffer, secret: string, now = Date.now()) {
  const id = headers.get("svix-id") ?? "",
    timestamp = headers.get("svix-timestamp") ?? "";
  if (
    !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret) ||
    !/^[\w-]{1,128}$/.test(id) ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300
  )
    return false;
  const key = Buffer.from(secret.slice(6), "base64");
  if (key.length < 16) return false;
  const expected = createHmac("sha256", key)
    .update(id + "." + timestamp + ".")
    .update(body)
    .digest();
  return (headers.get("svix-signature") ?? "").split(" ").some((part) => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(part)) return false;
    return timingSafeEqual(expected, Buffer.from(part.slice(3), "base64"));
  });
}

export async function recordMailEvent(id: string, payload: unknown) {
  const event = mailEvent.safeParse(payload);
  if (!event.success) return 204;
  const { data, type, created_at } = event.data;
  const tags = data.tags;
  const marked = Array.isArray(tags)
    ? tags.some((t) => t?.name === "module" && t.value === "support")
    : typeof tags === "object" && tags !== null && "module" in tags && tags.module === "support";
  // Resolve against support's own provider IDs, including messages sent by the fallback.
  const [job] = await db.execute<{ id: string }>(
    sql`select id from support_desk.outbox where kind in ('ack','reply') and provider_id=${data.email_id}`
  );
  if (!job) return marked ? 503 : 204; // An early support event must be retried after dispatch commits.
  await db.execute(sql`insert into support_desk.mail_events(event_id,job_id,event_type,occurred_at)
  values(${id},${job.id},${type.slice(6)},${created_at}) on conflict(event_id) do nothing`);
  return 204;
}
