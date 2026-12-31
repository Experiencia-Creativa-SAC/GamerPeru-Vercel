-- Read-only. Connect through the runtime role; run after the grants, before serving traffic.
SELECT current_user, current_database(), rolbypassrls, rolsuper
FROM pg_roles WHERE rolname=current_user;
SELECT n.nspname, c.relname, c.relrowsecurity, pg_get_userbyid(c.relowner) AS owner,
 has_table_privilege(current_user,c.oid,'SELECT') AS can_read,
 has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
 has_table_privilege(current_user,c.oid,'UPDATE') AS can_update_table,
 has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
 has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='support_desk' AND c.relkind='r' ORDER BY c.relname;
SELECT has_sequence_privilege(current_user,'support_desk.reference_seq','USAGE') AS next_reference,
 has_column_privilege(current_user,'support_desk.inquiries','sender','UPDATE') AS can_rewrite_sender,
 has_column_privilege(current_user,'support_desk.inquiries','status','UPDATE') AS can_set_status,
 has_schema_privilege('anon','support_desk','USAGE') AS anon_access,
 has_schema_privilege('authenticated','support_desk','USAGE') AS customer_access;
