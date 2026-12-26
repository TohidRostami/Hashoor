/**
 * One-time data migration for the "sizes belong to each product's color" change.
 *
 *   npm run db:migrate-sizes
 *
 * Before: every variant pointed at a store-wide Size row (variant.sizeId).
 * Now:    every variant carries its own size (sizeName / sizeNote / sortOrder).
 *
 * What it does, in order:
 *   1. adds the new columns / index the schema needs (same additive step as
 *      `npm run db:apply` — nothing is dropped),
 *   2. copies the name, description and order of each variant's old Size into
 *      the variant itself.
 *
 * It only ever FILLS rows that have no sizeName yet, never overwrites, and the
 * old size table and sizeId column are left untouched — so it is safe to run
 * more than once, and a backup of the database is still all you need to roll
 * back. Works on whatever the other db scripts use: Turso when
 * TURSO_DATABASE_URL is set, otherwise the local SQLite file (DATABASE_URL).
 */
import { applySchema, openTarget } from "./apply-schema";

async function main() {
  const target = openTarget();
  console.log(`→ Migrating sizes in ${target.label}`);

  try {
    const added = await applySchema(target);
    if (added) console.log(`  schema: ${added} column(s) added`);

    // Nothing to copy when the old table was never there (a database created
    // from the new schema.sql still has it, but be defensive).
    const tables = await target.all(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='size'`,
    );
    if (tables.length === 0) {
      console.log("✓ No legacy size table — nothing to migrate.");
      return;
    }

    const copied = await target.run(
      `UPDATE product_variant SET
         sizeName  = (SELECT name        FROM size WHERE size.id = product_variant.sizeId),
         sizeNote  = (SELECT description FROM size WHERE size.id = product_variant.sizeId),
         sortOrder = COALESCE((SELECT sortOrder FROM size WHERE size.id = product_variant.sizeId), 0)
       WHERE sizeId IS NOT NULL AND sizeName IS NULL`,
    );

    const left = await target.all(
      `SELECT COUNT(*) AS n FROM product_variant WHERE sizeId IS NOT NULL AND sizeName IS NULL`,
    );
    const total = await target.all(
      `SELECT COUNT(*) AS n FROM product_variant WHERE sizeName IS NOT NULL`,
    );
    console.log(`  copied the size into ${copied} variant(s)`);
    console.log(
      `✓ Done — ${Number(total[0]?.n ?? 0)} variant(s) now carry their own size` +
        (Number(left[0]?.n ?? 0)
          ? `, ${Number(left[0]?.n)} still without one (their old size row was deleted).`
          : "."),
    );
  } finally {
    target.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
