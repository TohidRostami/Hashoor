/**
 * Creates (or additively updates) the database schema from
 * prisma/schema.prisma without needing Prisma's schema engine:
 *
 *   - TURSO_DATABASE_URL set  → applies to Turso/libSQL (production)
 *   - otherwise               → applies to the local SQLite file
 *                               (DATABASE_URL, default file:./prisma/dev.db)
 *
 * Safe to re-run: tables/indexes use IF NOT EXISTS, and columns that a
 * newer schema added are appended with ALTER TABLE ADD COLUMN. It never
 * drops or rewrites anything — for destructive changes (renaming or
 * removing a column) use `prisma migrate diff` and review the SQL.
 */
import "dotenv/config";
import Database from "better-sqlite3";
import { createClient } from "@libsql/client";
import { buildSchemaSql, listColumns } from "./schema-sql";

type Runner = {
  label: string;
  exec: (sql: string) => Promise<void>;
  columns: (table: string) => Promise<string[]>;
  /** One statement that changes rows; resolves to the number of rows touched. */
  run: (sql: string) => Promise<number>;
  /** A SELECT; resolves to its rows. */
  all: (sql: string) => Promise<Record<string, unknown>[]>;
  close: () => void;
};

export function openTarget(): Runner {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  if (tursoUrl) {
    const client = createClient({
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    return {
      label: `Turso (${tursoUrl})`,
      exec: async (sql) => {
        await client.executeMultiple(sql);
      },
      columns: async (table) => {
        const r = await client.execute(`PRAGMA table_info("${table}")`);
        return r.rows.map((row) => String(row.name));
      },
      run: async (sql) => (await client.execute(sql)).rowsAffected,
      all: async (sql) =>
        (await client.execute(sql)).rows.map((row) => ({ ...row })),
      close: () => client.close(),
    };
  }

  const url = (process.env.DATABASE_URL ?? "file:./prisma/dev.db").replace(
    /^file:/,
    "",
  );
  const db = new Database(url);
  return {
    label: `SQLite (${url})`,
    exec: async (sql) => {
      db.exec(sql);
    },
    columns: async (table) =>
      (
        db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]
      ).map((r) => r.name),
    run: async (sql) => db.prepare(sql).run().changes,
    all: async (sql) => db.prepare(sql).all() as Record<string, unknown>[],
    close: () => db.close(),
  };
}

/** Creates / extends the tables on an already opened target. */
export async function applySchema(target: Runner): Promise<number> {
  // Tables first, indexes last: an index can sit on a column that an older
  // database doesn't have yet, so the missing columns are added in between.
  const sql = buildSchemaSql();
  const firstIndex = sql.search(/^CREATE (UNIQUE )?INDEX/m);
  const tablesSql = firstIndex === -1 ? sql : sql.slice(0, firstIndex);
  const indexesSql = firstIndex === -1 ? "" : sql.slice(firstIndex);
  await target.exec(tablesSql);

  // Additive sync for databases created from an older schema version.
  let added = 0;
  for (const [table, wanted] of listColumns()) {
    const existing = new Set(await target.columns(table));
    for (const col of wanted) {
      if (existing.has(col.name)) continue;
      if (/NOT NULL/.test(col.def) && !/DEFAULT/.test(col.def)) {
        console.warn(
          `! ${table}.${col.name} is NOT NULL without a default — add it manually (SQLite can't ALTER it in).`,
        );
        continue;
      }
      const def = col.def.replace(/ NOT NULL PRIMARY KEY/, "");
      await target.exec(`ALTER TABLE "${table}" ADD COLUMN ${def};`);
      console.log(`  + ${table}.${col.name}`);
      added++;
    }
  }

  if (indexesSql) await target.exec(indexesSql);
  return added;
}

async function main() {
  const target = openTarget();
  console.log(`→ Applying schema to ${target.label}`);
  const added = await applySchema(target);
  target.close();
  console.log(`✓ Schema ready${added ? ` (${added} column(s) added)` : ""}.`);
}

// Run only when started directly (`npm run db:apply`), not when imported by
// another script such as migrate-sizes.ts.
if (/apply-schema\.[cm]?[jt]s$/.test(process.argv[1] ?? "")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
