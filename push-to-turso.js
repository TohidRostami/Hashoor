"use strict";
/**
 * push-to-turso.js - copy the LOCAL SQLite database (prisma/dev.db) to Turso.
 *
 * Unlike the first migrate-to-turso.js (which only worked for an EMPTY Turso
 * database), this script also works when Turso already has an older copy of
 * the schema and some data:
 *
 *   1. SCHEMA  - creates missing tables, adds missing columns, creates missing
 *                indexes. Never drops or changes anything that already exists.
 *   2. DATA    - default mode is ADDITIVE: rows that Turso does not have yet are
 *                inserted, rows it already has are left untouched.
 *                --replace makes Turso an exact mirror of the local data (it
 *                deletes the Turso rows of the copied tables first, after
 *                writing a JSON backup of the whole Turso database).
 *
 * By default NOTHING IS WRITTEN: the script only prints what it would do.
 * Add --apply to really do it.
 *
 * Connection: put these two lines in a file named .env.turso (it is ignored by
 * git because of the ".env*" rule) or export them in the shell. They are NOT
 * read from your normal .env when they are commented out there.
 *     TURSO_DATABASE_URL="libsql://<db>-<org>.turso.io"
 *     TURSO_AUTH_TOKEN="..."
 *
 * Usage (project root):
 *     node push-to-turso.js                        # preview only
 *     node push-to-turso.js --apply                # schema + add missing rows
 *     node push-to-turso.js --apply --schema-only  # only the schema changes
 *     node push-to-turso.js --apply --replace      # exact mirror (backup first)
 *
 * Other options:
 *     --from=path/to/file.db   source database (default: DATABASE_URL, else prisma/dev.db)
 *     --include-sessions       also copy the "session" and "verification" tables
 *                              (skipped by default: login sessions and OTP codes)
 *
 * Needs only @libsql/client and dotenv, which the project already has.
 */
const fs = require("fs");
const path = require("path");

require("dotenv").config({ path: ".env.turso", quiet: true });
require("dotenv").config({ quiet: true });
const { createClient } = require("@libsql/client");

const KNOWN_FLAGS = ["--apply", "--replace", "--schema-only", "--include-sessions", "--from", "--help", "-h"];
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => {
    const a = argv.find((x) => x.startsWith(name + "="));
    return a ? a.slice(name.length + 1) : undefined;
};

const APPLY = flag("--apply");
const REPLACE = flag("--replace");
const SCHEMA_ONLY = flag("--schema-only");
const INCLUDE_AUTH_STATE = flag("--include-sessions");
const BATCH_SIZE = 50;
const AUTH_STATE_TABLES = new Set(["session", "verification"]);
const INTERNAL_TABLE = /^(sqlite_|libsql_|_cf_|_prisma_migrations$)/;
const TRANSIENT = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket|network|timeout|timed out|other side closed|websocket|50[234]/i;

function die(msg) {
    console.error("\nERROR: " + msg);
    process.exit(1);
}

for (const a of argv) {
    if (a.startsWith("-") && !KNOWN_FLAGS.includes(a.split("=")[0])) die(`unknown option "${a}" (try --help)`);
}
if (flag("--help") || flag("-h")) {
    const text = fs.readFileSync(__filename, "utf8").split("*/")[0];
    console.log(text.replace(/^\/\*\*\n|^ \* ?/gm, "").replace(/^"use strict";\n/, ""));
    process.exit(0);
}
if (REPLACE && SCHEMA_ONLY) die("--replace and --schema-only cannot be combined");

// ---------------------------------------------------------------- helpers
const q = (id) => '"' + String(id).replace(/"/g, '""') + '"';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(label, fn) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fn();
        } catch (e) {
            const msg = (e && e.message) || String(e);
            if (attempt >= 5 || !TRANSIENT.test(msg)) throw e;
            const wait = 1500 * attempt;
            console.log(`  .. ${label}: ${msg.split("\n")[0]} - retry ${attempt}/4 in ${wait} ms`);
            await sleep(wait);
        }
    }
}

function resolveLocal() {
    const envUrl = process.env.DATABASE_URL;
    const fromEnv = envUrl && envUrl.startsWith("file:") ? envUrl.slice(5) : undefined;
    const raw = opt("--from") || process.env.LOCAL_DB_PATH || fromEnv || "prisma/dev.db";
    const abs = path.resolve(process.cwd(), raw);
    const rel = path.relative(process.cwd(), abs).split(path.sep).join("/");
    return { abs, rel, url: "file:" + (rel || abs) };
}

let local;
let remote;

async function listObjects(client, type) {
    const r = await client.execute({
        sql: "SELECT name, sql FROM sqlite_master WHERE type = ? AND sql IS NOT NULL ORDER BY name",
        args: [type],
    });
    return r.rows.map((x) => ({ name: String(x.name), sql: String(x.sql) })).filter((x) => !INTERNAL_TABLE.test(x.name));
}

async function tableInfo(client, table) {
    const r = await client.execute(`PRAGMA table_info(${q(table)})`);
    return r.rows.map((x) => ({
        name: String(x.name),
        type: x.type == null ? "" : String(x.type),
        notnull: Number(x.notnull) === 1,
        dflt: x.dflt_value == null ? null : String(x.dflt_value),
        pk: Number(x.pk),
    }));
}

async function count(client, table) {
    const r = await client.execute(`SELECT COUNT(*) AS n FROM ${q(table)}`);
    return Number(r.rows[0].n);
}

/** Parents before children, so foreign keys are satisfied while inserting. */
async function dependencyOrder(names) {
    const set = new Set(names);
    const deps = new Map();
    for (const t of names) {
        const fk = await local.execute(`PRAGMA foreign_key_list(${q(t)})`);
        deps.set(t, new Set(fk.rows.map((r) => String(r.table)).filter((p) => p !== t && set.has(p))));
    }
    const out = [];
    const done = new Set();
    let progress = true;
    while (out.length < names.length && progress) {
        progress = false;
        for (const t of names) {
            if (!done.has(t) && [...deps.get(t)].every((d) => done.has(d))) {
                out.push(t);
                done.add(t);
                progress = true;
            }
        }
    }
    for (const t of names) if (!done.has(t)) out.push(t); // circular references: keep original order
    return out;
}

// ---------------------------------------------------------------- schema
function addColumnOp(table, c, notes) {
    if (c.pk > 0) {
        notes.push(`cannot add primary-key column ${table}.${c.name} to an existing table - skipped`);
        return null;
    }
    const expressionDefault = c.dflt != null && /[()]|CURRENT_(TIMESTAMP|DATE|TIME)/i.test(c.dflt);
    let sql = `ALTER TABLE ${q(table)} ADD COLUMN ${q(c.name)}${c.type ? " " + c.type : ""}`;
    if (c.dflt != null && !expressionDefault) sql += ` DEFAULT ${c.dflt}`;
    if (c.notnull && c.dflt != null && !expressionDefault) {
        sql += " NOT NULL";
    } else if (c.notnull) {
        notes.push(
            `${table}.${c.name} is NOT NULL locally, but SQLite cannot add such a column without a constant default; ` +
            `it is added as nullable on Turso (existing Turso rows get NULL there)`
        );
    }
    return { label: `add column ${table}.${c.name}`, sql };
}

async function planSchema() {
    const localTables = await listObjects(local, "table");
    const remoteTables = await listObjects(remote, "table");
    const remoteNames = new Set(remoteTables.map((t) => t.name));
    const localNames = new Set(localTables.map((t) => t.name));
    const ops = [];
    const notes = [];

    for (const t of localTables) {
        if (!remoteNames.has(t.name)) {
            ops.push({ label: `create table ${t.name}`, sql: t.sql });
            continue;
        }
        const lc = await tableInfo(local, t.name);
        const rc = await tableInfo(remote, t.name);
        const have = new Set(rc.map((c) => c.name));
        for (const c of lc) {
            if (!have.has(c.name)) {
                const op = addColumnOp(t.name, c, notes);
                if (op) ops.push(op);
            }
        }
        const lcNames = new Set(lc.map((c) => c.name));
        for (const c of rc) if (!lcNames.has(c.name)) notes.push(`Turso has an extra column ${t.name}.${c.name} (left untouched)`);
    }
    for (const t of remoteTables) if (!localNames.has(t.name)) notes.push(`Turso has an extra table "${t.name}" (left untouched)`);

    const remoteIdx = new Set((await listObjects(remote, "index")).map((i) => i.name));
    for (const i of await listObjects(local, "index")) {
        if (!remoteIdx.has(i.name)) ops.push({ label: `create index ${i.name}`, sql: i.sql, soft: true });
    }
    return { ops, notes, localTables, remoteNames };
}

async function applySchema(ops) {
    for (const op of ops) {
        try {
            await retry(op.label, () => remote.execute(op.sql));
            console.log("  done: " + op.label);
        } catch (e) {
            const msg = (e && e.message) || String(e);
            if (/already exists|duplicate column/i.test(msg)) {
                console.log("  skip: " + op.label + " (already there)");
            } else if (op.soft) {
                console.log(`  WARN: ${op.label} failed: ${msg.split("\n")[0]}`);
            } else {
                throw new Error(`${op.label} failed: ${msg}`);
            }
        }
    }
}

// ---------------------------------------------------------------- backup
function encodeValue(v) {
    if (v instanceof ArrayBuffer) return { __blob: Buffer.from(v).toString("base64") };
    if (ArrayBuffer.isView(v)) return { __blob: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") };
    if (typeof v === "bigint") return { __bigint: v.toString() };
    return v;
}

async function backupRemote() {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
    const file = path.resolve(process.cwd(), `turso-backup-${stamp}.json`);
    const dump = {};
    for (const t of await listObjects(remote, "table")) {
        const r = await retry("backup " + t.name, () => remote.execute(`SELECT * FROM ${q(t.name)}`));
        dump[t.name] = { columns: r.columns, rows: r.rows.map((row) => r.columns.map((_, i) => encodeValue(row[i]))) };
    }
    fs.writeFileSync(file, JSON.stringify(dump));
    return file;
}

// ---------------------------------------------------------------- data
async function pkValues(client, table, pkCol) {
    const r = await client.execute(`SELECT ${q(pkCol)} AS v FROM ${q(table)}`);
    return new Set(r.rows.map((x) => String(x.v)));
}

async function previewData(order, remoteNames) {
    const rows = [];
    for (const t of order) {
        const info = await tableInfo(local, t);
        const localN = await count(local, t);
        const exists = remoteNames.has(t);
        const remoteN = exists ? await count(remote, t) : 0;
        let fresh = "?";
        const pks = info.filter((c) => c.pk > 0);
        if (!exists) fresh = String(localN);
        else if (pks.length === 1) {
            const have = await pkValues(remote, t, pks[0].name);
            const mine = await pkValues(local, t, pks[0].name);
            fresh = String([...mine].filter((v) => !have.has(v)).length);
        }
        rows.push({ t, localN, remoteN, fresh, exists });
    }
    return rows;
}

async function copyTable(t) {
    const res = await local.execute(`SELECT * FROM ${q(t)}`);
    const cols = res.columns;
    if (res.rows.length === 0) return { read: 0, written: 0 };
    const verb = REPLACE ? "INSERT OR REPLACE" : "INSERT OR IGNORE";
    const sql = `${verb} INTO ${q(t)} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
    let written = 0;
    for (let i = 0; i < res.rows.length; i += BATCH_SIZE) {
        const chunk = res.rows.slice(i, i + BATCH_SIZE).map((row) => ({ sql, args: cols.map((_, k) => row[k]) }));
        const results = await retry(`${t} rows ${i + 1}-${i + chunk.length}`, () => remote.batch(chunk, "write"));
        written += results.reduce((n, r) => n + (r.rowsAffected || 0), 0);
    }
    return { read: res.rows.length, written };
}

function printTable(headers, rows) {
    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
    const line = (r) => "  " + r.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join("  ");
    console.log(line(headers));
    for (const r of rows) console.log(line(r));
}

// ---------------------------------------------------------------- main
async function main() {
    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    if (!tursoUrl) die("TURSO_DATABASE_URL is not set. Put TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in a file named .env.turso (or export them).");
    if (!tursoUrl.startsWith("file:") && !tursoToken) die("TURSO_AUTH_TOKEN is not set (see .env.turso).");

    const src = resolveLocal();
    if (!fs.existsSync(src.abs)) die(`source database not found: ${src.abs}`);
    if (tursoUrl.startsWith("file:") && path.resolve(process.cwd(), tursoUrl.slice(5)) === src.abs) die("source and target are the same file");

    local = createClient({ url: src.url });
    remote = createClient({ url: tursoUrl, authToken: tursoToken });

    console.log("Source (local): " + src.rel);
    console.log("Target (Turso): " + tursoUrl.replace(/\?.*$/, ""));
    const mode = SCHEMA_ONLY ? "SCHEMA ONLY" : REPLACE ? "REPLACE (Turso data becomes a copy of local data)" : "ADDITIVE (add missing rows, never overwrite)";
    console.log("Mode:           " + mode);
    console.log(APPLY ? "Run:            APPLY - changes will be written\n" : "Run:            PREVIEW - nothing is written (add --apply to execute)\n");

    await retry("connect", () => remote.execute("SELECT 1"));

    const plan = await planSchema();
    console.log(`Schema changes needed on Turso: ${plan.ops.length}`);
    for (const op of plan.ops) console.log("  + " + op.label);
    for (const n of plan.notes) console.log("  note: " + n);

    let names = plan.localTables.map((t) => t.name);
    const skipped = names.filter((n) => AUTH_STATE_TABLES.has(n) && !INCLUDE_AUTH_STATE);
    names = names.filter((n) => !skipped.includes(n));
    const order = await dependencyOrder(names);

    if (!SCHEMA_ONLY) {
        console.log("\nData (" + (REPLACE ? "tables that will be replaced" : "rows that would be added") + "):");
        const prev = await previewData(order, plan.remoteNames);
        printTable(
            ["table", "local", "turso", REPLACE ? "will have" : "new rows"],
            prev.map((p) => [p.t + (p.exists ? "" : " (new)"), p.localN, p.remoteN, REPLACE ? p.localN : p.fresh])
        );
        if (skipped.length) console.log(`  not copied: ${skipped.join(", ")} (use --include-sessions to copy them)`);
        if (REPLACE) {
            console.log("  note: deleting users also deletes their login sessions (foreign-key cascade), so everyone is logged out,");
            console.log("        and the Turso users/passwords become the local ones.");
        } else {
            console.log("  note: rows that already exist in Turso are NOT modified (not even their new columns). Use --replace to mirror local data.");
        }
    }

    if (!APPLY) {
        console.log("\nPreview only. Re-run with --apply to execute" + (REPLACE ? ". A JSON backup of Turso is written first." : "."));
        return;
    }

    if (REPLACE) {
        const file = await backupRemote();
        console.log("\nBackup of the current Turso data written to: " + file + "  (keep it private, do not commit it)");
    }

    console.log("\nApplying schema...");
    await applySchema(plan.ops);

    if (SCHEMA_ONLY) {
        console.log("\nDone (schema only).");
        return;
    }

    if (REPLACE) {
        console.log("\nClearing Turso tables (children first)...");
        for (const t of [...order].reverse()) {
            await retry("delete " + t, () => remote.execute(`DELETE FROM ${q(t)}`));
            console.log("  cleared: " + t);
        }
    }

    console.log("\nCopying data...");
    const summary = [];
    for (const t of order) {
        const { read, written } = await copyTable(t);
        const now = await count(remote, t);
        summary.push([t, read, written, now]);
        console.log(`  ${t}: ${written}/${read} rows written`);
    }
    console.log("");
    printTable(["table", "local", "written", "turso now"], summary);
    console.log("\nDone.");
}

main()
    .catch((err) => {
        const msg = (err && err.message) || String(err);
        console.error("\nFAILED: " + msg);
        if (TRANSIENT.test(msg) && String(process.env.TURSO_DATABASE_URL || "").startsWith("libsql://")) {
            console.error('Connection problem? Try the HTTPS form of the URL: replace "libsql://" with "https://" in .env.turso and run again.');
        }
        console.error("Running the same command again is safe: schema changes and row copies are idempotent. (With --replace, the first backup file keeps the original Turso data.)");
        process.exitCode = 1;
    })
    .finally(() => {
        try {
            if (local) local.close();
            if (remote) remote.close();
        } catch { }
    });