import { sql } from "drizzle-orm";

// Use with support_desk.outbox aliased as o. Later complaints or bounces may follow delivery.
// A legacy status from polling carries the same weight as the corresponding signed event.
export const mailStatus = sql`coalesce((select stage from (
 select event_type as stage,occurred_at from support_desk.mail_events where job_id=o.id
 union all select o.status, o.sent_at
) stages order by case stage when 'complained' then 6 when 'bounced' then 5 when 'failed' then 4
 when 'delivered' then 3 when 'delivery_delayed' then 2 when 'sent' then 1 else 0 end desc,
 occurred_at desc nulls last limit 1),o.status)`;
