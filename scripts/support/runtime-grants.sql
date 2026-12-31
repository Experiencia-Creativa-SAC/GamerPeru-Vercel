-- Run as migration owner with psql -v ON_ERROR_STOP=1 -v runtime_role=... .
-- Deliberately separate from the migration: the operator supplies the verified Worker role.
BEGIN;
SELECT set_config('support.runtime_role', :'runtime_role', true);
DO $$
DECLARE target text := current_setting('support.runtime_role'); tab text;
BEGIN
 IF target IN ('anon','authenticated','service_role','authenticator','PUBLIC') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=target)
 THEN RAISE EXCEPTION 'Invalid server role'; END IF;
 EXECUTE format('GRANT USAGE ON SCHEMA support_desk TO %I',target);
 EXECUTE format('GRANT USAGE ON SEQUENCE support_desk.reference_seq TO %I',target);
 FOREACH tab IN ARRAY ARRAY['inquiries','entries','outbox','attempts','limits','preferences','settings_audit','mail_events'] LOOP
  EXECUTE format('GRANT SELECT ON support_desk.%I TO %I',tab,target);
  IF tab <> 'preferences' THEN EXECUTE format('GRANT INSERT ON support_desk.%I TO %I',tab,target); END IF;
  IF tab IN ('preferences','outbox','attempts','limits') THEN EXECUTE format('GRANT UPDATE ON support_desk.%I TO %I',tab,target); END IF;
  EXECUTE format('DROP POLICY IF EXISTS support_runtime ON support_desk.%I',tab);
  EXECUTE format('CREATE POLICY support_runtime ON support_desk.%I TO %I USING (true) WITH CHECK (true)',tab,target);
 END LOOP;
 EXECUTE format('GRANT UPDATE (status,priority,assignee,touched_at,read_at,first_response_at,resolved_at) ON support_desk.inquiries TO %I',target);
 EXECUTE format('GRANT DELETE ON support_desk.limits TO %I',target);
END $$;
COMMIT;
