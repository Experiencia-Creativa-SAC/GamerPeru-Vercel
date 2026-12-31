import "server-only";
import { supportDb as db } from "@/lib/support/database";
import { sql } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/rbac";
export async function supportStaff() {
  await requirePermission("support:manage");
  return Array.from(
    await db.execute<{ id: string; label: string }>(
      sql`select id,label from support_desk.assignable_staff order by label`
    )
  );
}
