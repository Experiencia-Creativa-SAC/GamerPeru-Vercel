-- Signed provider metadata only. The original outbox remains readable by the fallback Worker.
CREATE TABLE support_desk.mail_events (
 event_id text PRIMARY KEY,
 job_id uuid NOT NULL REFERENCES support_desk.outbox(id),
 event_type text NOT NULL CHECK(event_type IN ('sent','delivery_delayed','delivered','failed','bounced','complained')),
 occurred_at timestamptz NOT NULL
);
--> statement-breakpoint
ALTER TABLE support_desk.mail_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX ON support_desk.mail_events(job_id);
--> statement-breakpoint
CREATE UNIQUE INDEX support_mail_provider_id ON support_desk.outbox(provider_id)
 WHERE provider_id IS NOT NULL AND kind IN ('ack','reply');
