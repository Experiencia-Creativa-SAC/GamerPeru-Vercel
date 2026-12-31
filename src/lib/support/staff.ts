import "server-only";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/rbac";
export async function supportStaff() {
  await requirePermission("support:manage");
  return Array.from(
    await db.execute<{ id: string; label: string }>(
      sql`select distinct u.auth_user_id id, coalesce(nullif(trim(concat_ws(' ', cp.first_name, cp.last_name)), ''), u.auth_user_id::text) label from user_roles u left join customer_profiles cp on cp.auth_user_id=u.auth_user_id join role_permissions rp on rp.role_id=u.role_id join permissions p on p.id=rp.permission_id where p.name='support:manage' order by label`
    )
  );
}
