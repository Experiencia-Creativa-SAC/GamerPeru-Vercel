import "server-only";
import { sql } from "drizzle-orm";
import { supportDb as db } from "@/lib/support/database";
import { digest, seal, searchKey } from "./private-data";
import type { ContactInquiry, DistributorInquiry } from "./inquiry-schema";

export async function receive(
  source: string,
  requestKey: string,
  data: ContactInquiry | DistributorInquiry,
  ip: string
) {
  const fingerprint = digest("receipt", JSON.stringify([source, data]));
  const { message, ...sender } = data;
  const topic = "topic" in data ? data.topic : "Distribución";
  const keys = [data.name, data.email, ...("company" in data ? [data.company] : [])].map(searchKey);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestKey},0))`);
    const [existing] = await tx.execute<{ reference: string; fingerprint: string }>(
      sql`select reference,fingerprint from support_desk.inquiries where request_key=${requestKey}::uuid`
    );
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new Error("REQUEST_CONFLICT");
      return existing.reference;
    }
    const bucket = digest("ip-hour", Math.floor(Date.now() / 3600000) + ":" + ip);
    const budget =
      await tx.execute(sql`insert into support_desk.limits values (${bucket},1,now()+interval '2 hours')
   on conflict(bucket) do update set hits=support_desk.limits.hits+1 where support_desk.limits.hits<12 returning hits`);
    if (!budget.length) throw new Error("RATE_LIMIT");
    const [inquiry] = await tx.execute<{
      id: string;
      reference: string;
    }>(sql`insert into support_desk.inquiries (request_key,fingerprint,source,topic,sender,search_keys)
  values (${requestKey},${fingerprint},${source},${topic},${seal(JSON.stringify(sender))},ARRAY[${sql.join(
    keys.map((k) => sql`${k}`),
    sql`,`
  )}]) returning id, reference`);
    if (!inquiry) throw new Error("RECEIPT_UNAVAILABLE");
    await tx.execute(
      sql`insert into support_desk.entries(inquiry_id,kind,body) values (${inquiry.id},'original',${seal(message)})`
    );
    await tx.execute(sql`insert into support_desk.outbox(inquiry_id,kind)
  select ${inquiry.id}::uuid,'telegram' from support_desk.preferences where telegram and ${source}=any(sources)
  union all select ${inquiry.id}::uuid,'ack' from support_desk.preferences where acknowledgement`);
    return inquiry.reference;
  });
}
