import { db } from "@/db";
import { sql } from "drizzle-orm";
import { adminJson, withAdminAccess } from "@/lib/admin/admin-api";
import { buildAttentionSnapshot, fetchStoreSnapshot } from "@/lib/admin/dashboard-overview";

export const dynamic = "force-dynamic";

/** Pending work for the sidebar badges and the bell: one aggregate query, filtered by role. */
export function GET() {
  return withAdminAccess(async (can) => {
    const snapshot = await fetchStoreSnapshot(can);
    const attention = buildAttentionSnapshot(snapshot, can, new Date());
    if (can("support:manage")) {
      const [row] = await db.execute<{ count: number }>(
        sql`select count(*)::int as count from support_desk.inquiries where read_at is null`
      );
      return adminJson({
        ...attention,
        badges: { ...attention.badges, unreadSupport: row?.count ?? 0 },
      });
    }
    return adminJson(attention);
  });
}
