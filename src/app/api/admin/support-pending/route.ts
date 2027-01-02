import { sql } from "drizzle-orm";
import { adminJson, withAdminAccess } from "@/lib/admin/admin-api";
import { supportDb } from "@/lib/support/database";

export const dynamic = "force-dynamic";

export function GET() {
  return withAdminAccess(async (can) => {
    if (!can("support:manage")) return adminJson({ error: "FORBIDDEN" }, 403);
    const [row] = await supportDb.execute<{ count: number }>(
      sql`select count(*)::int as count from support_desk.inquiries where status in ('Nueva', 'En atención')`
    );
    if (!row) return adminJson({ error: "UNAVAILABLE" }, 503);
    return adminJson({ count: row.count });
  });
}
