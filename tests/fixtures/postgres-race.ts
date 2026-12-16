import type postgres from "postgres";
import { expect } from "vitest";

/** Run the second operation while the first holds its transaction locks. */
export async function withConcurrentLock<T>(
  sql: postgres.Sql,
  hold: (tx: postgres.TransactionSql) => Promise<void>,
  concurrent: () => Promise<T>
) {
  let pending: Promise<{ value: T } | { error: unknown }> | undefined;
  await sql.begin(async (tx) => {
    const [connection] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await hold(tx);
    pending = concurrent().then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    await expect
      .poll(
        async () => {
          const [result] = await sql<{ waiting: boolean }[]>`
        SELECT EXISTS (
          SELECT FROM pg_stat_activity
          WHERE ${connection!.pid} = ANY(pg_blocking_pids(pid))
        ) AS waiting`;
          return result?.waiting;
        },
        { timeout: 4000, interval: 40 }
      )
      .toBe(true);
  });
  const outcome = await pending!;
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}
