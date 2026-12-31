import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import postgres from "postgres";
import dotenv from "dotenv";
import { resolveMigrationTarget } from "../../src/db/migration-guard.ts";

// Drizzle skips entries older than its high-water mark. Only the known 0033 gap is repairable.
export async function prepareOrder(client, folder) {
  const journal = JSON.parse(readFileSync(path.join(folder, "meta/_journal.json"), "utf8")).entries;
  const book = journal.find((e) => e.tag === "0033_complaints_book");
  if (!book || !journal.some((e) => e.tag === "0034_support_inbox")) return;
  if (book.idx !== 33 || book.when !== 1798566454503) throw Error("Unexpected 0033 journal entry");
  await client.begin(async (tx) => {
    if (!(await tx`select to_regclass('drizzle.__drizzle_migrations') as ledger`)[0].ledger) return;
    await tx`lock table drizzle.__drizzle_migrations in exclusive mode`;
    const [state] = await tx`select count(*) filter(where created_at=${book.when})::int recorded,
      max(created_at) latest, to_regnamespace('complaints_book') is not null installed from drizzle.__drizzle_migrations`;
    if ((state.recorded === 1) !== state.installed || state.recorded > 1)
      throw Error("Inconsistent complaints migration; review backup and ledger");
    if (state.recorded || Number(state.latest) < book.when) return;
    if (process.env.ALLOW_COMPLAINTS_0033_BACKFILL !== "true")
      throw Error("0033 precedes applied migrations; explicit authorized backfill required");
    const source = readFileSync(path.join(folder, book.tag + ".sql"), "utf8");
    // The same SQL and hash that Drizzle reads. DDL and ledger commit together.
    for (const statement of source.split("--> statement-breakpoint")) await tx.unsafe(statement);
    await tx`insert into drizzle.__drizzle_migrations(hash,created_at) values(${createHash("sha256").update(source).digest("hex")},${book.when})`;
  });
}

if (import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const folder = "src/db/migrations";
  if (existsSync(path.join(folder, "0033_complaints_book.sql"))) {
    dotenv.config({ path: existsSync(".env.local") ? ".env.local" : ".env" });
    const client = postgres(resolveMigrationTarget(process.env).targetUrl, { max: 1 });
    try {
      await prepareOrder(client, folder);
    } finally {
      await client.end();
    }
  }
}
