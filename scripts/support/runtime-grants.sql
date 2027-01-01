-- Run once as schema owner after 0034 + 0035. The new role cannot log in.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gp_support_runtime') THEN
    CREATE ROLE gp_support_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE
      NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
    COMMENT ON ROLE gp_support_runtime IS 'GamerPeru dedicated support runtime';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_roles r WHERE rolname='gp_support_runtime'
    AND r.rolconnlimit=5
    AND shobj_description(r.oid,'pg_authid')='GamerPeru dedicated support runtime'
    AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolinherit)
    AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid)
    AND NOT EXISTS (SELECT FROM pg_class c WHERE c.relowner=r.oid)
    AND NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspowner=r.oid)
    AND NOT EXISTS (SELECT FROM pg_database d WHERE d.datdba=r.oid)
  ) THEN RAISE EXCEPTION 'Unexpected support runtime identity'; END IF;
END $guard$;

-- This read-only projection exposes only staff eligible for assignment, never the customer table.
CREATE OR REPLACE VIEW support_desk.assignable_staff WITH (security_barrier=true) AS
  SELECT DISTINCT u.auth_user_id AS id,
    coalesce(nullif(trim(concat_ws(' ',cp.first_name,cp.last_name)),''),u.auth_user_id::text) AS label
  FROM public.user_roles u LEFT JOIN public.customer_profiles cp ON cp.auth_user_id=u.auth_user_id
  JOIN public.role_permissions rp ON rp.role_id=u.role_id
  JOIN public.permissions p ON p.id=rp.permission_id WHERE p.name='support:manage';
REVOKE ALL ON support_desk.assignable_staff FROM PUBLIC, anon, authenticated, service_role;

GRANT USAGE ON SCHEMA support_desk TO gp_support_runtime;
GRANT EXECUTE ON FUNCTION support_desk.next_reference_suffix() TO gp_support_runtime;
GRANT USAGE ON SEQUENCE support_desk.reference_seq TO gp_support_runtime;
GRANT SELECT ON support_desk.assignable_staff, support_desk.inquiries, support_desk.entries,
  support_desk.outbox, support_desk.attempts, support_desk.preferences, support_desk.limits,
  support_desk.mail_events TO gp_support_runtime;
GRANT INSERT (request_key,fingerprint,source,topic,sender,search_keys) ON support_desk.inquiries TO gp_support_runtime;
GRANT UPDATE (status,priority,assignee,touched_at,read_at,first_response_at,resolved_at) ON support_desk.inquiries TO gp_support_runtime;
GRANT INSERT (id,inquiry_id,actor,kind,body) ON support_desk.entries TO gp_support_runtime;
GRANT INSERT (inquiry_id,entry_id,kind) ON support_desk.outbox TO gp_support_runtime;
GRANT UPDATE (status,due_at,error_code,manual_retries,attempts,lease,provider_id,sent_at) ON support_desk.outbox TO gp_support_runtime;
GRANT INSERT (job_id,number,outcome) ON support_desk.attempts TO gp_support_runtime;
GRANT UPDATE (ended_at,outcome) ON support_desk.attempts TO gp_support_runtime;
GRANT UPDATE (telegram,sources,acknowledgement) ON support_desk.preferences TO gp_support_runtime;
GRANT INSERT (actor,action) ON support_desk.settings_audit TO gp_support_runtime;
GRANT INSERT ON support_desk.mail_events, support_desk.limits TO gp_support_runtime;
GRANT UPDATE (hits) ON support_desk.limits TO gp_support_runtime;
GRANT DELETE ON support_desk.limits TO gp_support_runtime;

DO $policies$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inquiries','entries','outbox','attempts','preferences','settings_audit','mail_events'] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=format('support_desk.%I',t)::regclass AND relrowsecurity)
    THEN RAISE EXCEPTION 'RLS required on %',t; END IF;
    EXECUTE format('DROP POLICY IF EXISTS gp_support_access ON support_desk.%I',t);
    EXECUTE format('CREATE POLICY gp_support_access ON support_desk.%I TO gp_support_runtime USING (true) WITH CHECK (true)',t);
  END LOOP;
END $policies$;
-- A broad permissive policy for a different role must not defeat the expiry condition.
DROP POLICY IF EXISTS gp_support_access ON support_desk.limits;
CREATE POLICY gp_support_access ON support_desk.limits TO gp_support_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS gp_support_expired ON support_desk.limits;
CREATE POLICY gp_support_expired ON support_desk.limits AS RESTRICTIVE FOR DELETE TO gp_support_runtime USING (expires_at <= now());
DO $verify$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='support_desk.limits'::regclass)
     OR has_schema_privilege('gp_support_runtime','support_desk','CREATE')
     OR has_column_privilege('gp_support_runtime','support_desk.inquiries','sender','UPDATE')
     OR has_table_privilege('gp_support_runtime','support_desk.inquiries','DELETE')
     OR has_table_privilege('gp_support_runtime','support_desk.entries','TRUNCATE')
     OR has_table_privilege('gp_support_runtime','public.customer_profiles','SELECT')
  THEN RAISE EXCEPTION 'Unexpected effective support privileges'; END IF;
END $verify$;
COMMIT;
