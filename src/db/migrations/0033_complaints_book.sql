-- The book is intentionally outside the schemas served by the Data API.
CREATE SCHEMA complaints_book;
--> statement-breakpoint
CREATE TABLE complaints_book.counter (
  year integer PRIMARY KEY,
  last_number integer NOT NULL CHECK (last_number > 0)
);
--> statement-breakpoint
CREATE TABLE complaints_book.intakes (
  id uuid PRIMARY KEY,
  year integer NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  registered_at timestamptz NOT NULL,
  due_on date NOT NULL,
  retain_until date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reclamo', 'queja')),
  request_key_hash text NOT NULL UNIQUE,
  payload_hash text NOT NULL,
  original_ciphertext text NOT NULL,
  backup_folio text UNIQUE,
  UNIQUE (year, number)
);
--> statement-breakpoint
CREATE INDEX complaints_intakes_payload_idx ON complaints_book.intakes(payload_hash, registered_at DESC);
--> statement-breakpoint
CREATE INDEX complaints_intakes_due_idx ON complaints_book.intakes(due_on, id);
--> statement-breakpoint
CREATE TABLE complaints_book.cases (
  intake_id uuid PRIMARY KEY REFERENCES complaints_book.intakes(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'recibida' CHECK (state IN ('recibida', 'en_atencion', 'respondida')),
  assigned_to uuid,
  revision integer NOT NULL DEFAULT 0,
  notified_at timestamptz
);
--> statement-breakpoint
CREATE TABLE complaints_book.history (
  id uuid PRIMARY KEY,
  intake_id uuid NOT NULL REFERENCES complaints_book.intakes(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  action text NOT NULL CHECK (action IN ('gestion', 'observacion', 'respuesta', 'entrega')),
  ciphertext text NOT NULL
);
--> statement-breakpoint
CREATE INDEX complaints_history_intake_idx ON complaints_book.history(intake_id, recorded_at);
--> statement-breakpoint
CREATE TABLE complaints_book.mail (
  id uuid PRIMARY KEY,
  intake_id uuid NOT NULL REFERENCES complaints_book.intakes(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('constancia', 'respuesta', 'aviso_nueva', 'aviso_vencimiento')),
  notice_recipient text,
  history_id uuid REFERENCES complaints_book.history(id),
  state text NOT NULL DEFAULT 'pendiente' CHECK (
    state IN ('pendiente', 'enviando', 'aceptado', 'entregado', 'demorado', 'fallido', 'revision', 'omitido')
  ),
  attempts integer NOT NULL DEFAULT 0,
  first_attempt_at timestamptz,
  resume_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  provider_id text UNIQUE,
  delivery_at timestamptz,
  delivery_event_id text,
  delivery_event_at timestamptz,
  UNIQUE (history_id),
  CHECK ((kind = 'respuesta') = (history_id IS NOT NULL)),
  CHECK ((kind IN ('aviso_nueva', 'aviso_vencimiento')) = (notice_recipient IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX complaints_single_notice_idx ON complaints_book.mail(intake_id, kind) WHERE kind <> 'respuesta';
--> statement-breakpoint
CREATE INDEX complaints_mail_queue_idx ON complaints_book.mail(resume_at) WHERE state IN ('pendiente', 'enviando');
--> statement-breakpoint
CREATE TABLE complaints_book.rate_buckets (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  hits integer NOT NULL CHECK (hits > 0)
);
--> statement-breakpoint
CREATE INDEX complaints_rate_expiry_idx ON complaints_book.rate_buckets(expires_at);
--> statement-breakpoint
CREATE TABLE complaints_book.mail_signals (
  event_id text PRIMARY KEY,
  provider_id uuid NOT NULL,
  event_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('entregado', 'fallido', 'demorado')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE INDEX complaints_mail_signals_provider_idx ON complaints_book.mail_signals(provider_id,event_at DESC);
--> statement-breakpoint
ALTER TABLE complaints_book.mail_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.counter ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.intakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.history ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.mail ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints_book.rate_buckets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON SCHEMA complaints_book FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA complaints_book FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
CREATE FUNCTION complaints_book.protect_original() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $function$
BEGIN
  RAISE EXCEPTION 'El registro del Libro es inmutable' USING ERRCODE = '23000';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER complaints_intake_immutable BEFORE UPDATE OR DELETE ON complaints_book.intakes
FOR EACH ROW EXECUTE FUNCTION complaints_book.protect_original();
--> statement-breakpoint
CREATE TRIGGER complaints_history_immutable BEFORE UPDATE OR DELETE ON complaints_book.history
FOR EACH ROW EXECUTE FUNCTION complaints_book.protect_original();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION complaints_book.protect_original() FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
INSERT INTO public.permissions (id, name) VALUES
  ('018f0000-0000-7000-8000-000000000091', 'complaints:manage'),
  ('018f0000-0000-7000-8000-000000000092', 'complaints:export')
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE (r.name IN ('SUPER_ADMIN', 'ADMIN_SUPPORT') AND p.name = 'complaints:manage')
   OR (r.name = 'SUPER_ADMIN' AND p.name = 'complaints:export')
ON CONFLICT DO NOTHING;
