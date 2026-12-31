-- Private SQL-owned module. 0033 is reserved for the independent complaints PR.
CREATE SCHEMA support_desk;
--> statement-breakpoint
REVOKE ALL ON SCHEMA support_desk FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
CREATE SEQUENCE support_desk.reference_seq;
--> statement-breakpoint
CREATE FUNCTION support_desk.next_reference_suffix() RETURNS text LANGUAGE sql VOLATILE AS $$
 SELECT lpad(n, greatest(6,length(n)), '0') FROM (SELECT nextval('support_desk.reference_seq')::text n) seq
$$;
--> statement-breakpoint
CREATE TABLE support_desk.inquiries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key uuid NOT NULL UNIQUE,
 fingerprint text NOT NULL, reference text NOT NULL UNIQUE DEFAULT
 ('GP-' || to_char(now() AT TIME ZONE 'America/Lima','YYYY') || '-' ||
  support_desk.next_reference_suffix()),
 source text NOT NULL CHECK(source IN ('contacto','distribuidores','tienda-oficial','preguntas-frecuentes')),
 topic text NOT NULL, sender text NOT NULL, search_keys text[] NOT NULL,
 status text NOT NULL DEFAULT 'Nueva' CHECK(status IN ('Nueva','En atención','Respondida','Resuelta','Archivada','Spam')),
 priority text NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Baja','Normal','Alta','Urgente')),
 assignee uuid, created_at timestamptz NOT NULL DEFAULT now(), touched_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz, first_response_at timestamptz, resolved_at timestamptz
);
--> statement-breakpoint
CREATE INDEX ON support_desk.inquiries(touched_at DESC,id);
--> statement-breakpoint
CREATE INDEX ON support_desk.inquiries(source,status,created_at);
--> statement-breakpoint
CREATE INDEX ON support_desk.inquiries(id) WHERE read_at IS NULL;
--> statement-breakpoint
CREATE INDEX ON support_desk.inquiries USING gin(search_keys);
--> statement-breakpoint
CREATE TABLE support_desk.entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inquiry_id uuid NOT NULL REFERENCES support_desk.inquiries,
 kind text NOT NULL CHECK(kind IN ('original','note','reply','change')), body text NOT NULL,
 actor uuid, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX ON support_desk.entries(inquiry_id,created_at);
--> statement-breakpoint
CREATE TABLE support_desk.preferences (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), telegram boolean NOT NULL DEFAULT false,
 sources text[] NOT NULL DEFAULT '{}', acknowledgement boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
INSERT INTO support_desk.preferences DEFAULT VALUES;
--> statement-breakpoint
CREATE TABLE support_desk.outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inquiry_id uuid REFERENCES support_desk.inquiries,
 entry_id uuid REFERENCES support_desk.entries, kind text NOT NULL CHECK(kind IN ('telegram','test','ack','reply')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','accepted','delivered','bounced','failed','cancelled')),
 attempts int NOT NULL DEFAULT 0, manual_retries int NOT NULL DEFAULT 0 CHECK(manual_retries BETWEEN 0 AND 3), due_at timestamptz NOT NULL DEFAULT now(), lease uuid,
 provider_id text, error_code text, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((kind='test')=(inquiry_id IS NULL)), CHECK((kind='reply')=(entry_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX ON support_desk.outbox(inquiry_id,kind) WHERE kind IN ('telegram','ack');
--> statement-breakpoint
CREATE UNIQUE INDEX ON support_desk.outbox(entry_id) WHERE entry_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX ON support_desk.outbox(due_at) WHERE status IN ('pending','processing');
--> statement-breakpoint
CREATE TABLE support_desk.attempts (
 job_id uuid NOT NULL REFERENCES support_desk.outbox, number int NOT NULL, outcome text NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz, PRIMARY KEY(job_id,number)
);
--> statement-breakpoint
CREATE TABLE support_desk.limits (bucket text PRIMARY KEY, hits int NOT NULL, expires_at timestamptz NOT NULL);
--> statement-breakpoint
CREATE INDEX ON support_desk.limits(expires_at);
--> statement-breakpoint
CREATE TABLE support_desk.settings_audit(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor uuid NOT NULL,action text NOT NULL,created_at timestamptz DEFAULT now());
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['inquiries','entries','preferences','outbox','attempts','limits','settings_audit'] LOOP
 EXECUTE format('ALTER TABLE support_desk.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END $$;
