import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const worker = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const localContext = {};
type Connection = ReturnType<typeof drizzle>;
type Transaction = Parameters<Parameters<Connection["transaction"]>[0]>[0];
const connections = new WeakMap<object, Connection>();

function connection() {
  const context = worker ? getCloudflareContext() : undefined;
  const scope = context?.ctx ?? localContext;
  let db = connections.get(scope);
  if (!db) {
    const binding = (
      context?.env as { SUPPORT_HYPERDRIVE?: { connectionString: string } } | undefined
    )?.SUPPORT_HYPERDRIVE;
    const url = worker ? binding?.connectionString : process.env.SUPPORT_DATABASE_URL;
    if (!url) throw new Error("SUPPORT_DATABASE_UNAVAILABLE");
    db = drizzle(
      postgres(url, {
        prepare: false,
        max: 1,
        max_pipeline: 0,
        connect_timeout: 10,
        idle_timeout: 20,
        connection: { statement_timeout: 15000 },
      })
    );
    connections.set(scope, db);
  }
  return db;
}

// Verify the backend identity on the same transaction that will read or change a case.
async function transaction<T>(action: (tx: Transaction) => Promise<T>) {
  return connection().transaction(async (tx) => {
    const [role] = await tx.execute<{ permitted: boolean }>(sql`select exists (
      select from pg_catalog.pg_roles r where r.rolname=current_user
      and r.rolcanlogin and r.rolconnlimit=5
      and current_user='gp_support_runtime' and current_user=session_user
      and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit)
      and not exists(select from pg_catalog.pg_auth_members m where m.member=r.oid)
    ) as permitted`);
    if (role?.permitted !== true) throw new Error("SUPPORT_DATABASE_IDENTITY");
    return action(tx);
  });
}

export const supportDb = {
  transaction,
  execute<T extends Record<string, unknown> = Record<string, unknown>>(query: SQL) {
    return transaction((tx) => tx.execute<T>(query));
  },
};
