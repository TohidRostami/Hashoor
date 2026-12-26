/**
 * Turns prisma/schema.prisma into plain SQLite/libSQL DDL — without Prisma's
 * schema engine, which can't reach Turso and isn't always downloadable.
 *
 *   npm run db:sql      rewrites prisma/schema.sql from the schema
 *   npm run db:apply    creates / additively updates the database (scripts/apply-schema.ts,
 *                       which imports buildSchemaSql() and listColumns() from here)
 *
 * It understands exactly what this project's schema uses: scalar fields,
 * enums (stored as TEXT), @id, @unique, @default, @updatedAt, @map,
 * @relation(fields/references/onDelete/onUpdate), @@map, @@unique, @@index.
 * Anything else throws, so a schema feature it doesn't know can never be
 * silently dropped from the database.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type ColumnDef = {
  name: string;
  /** The full column definition as used in CREATE TABLE / ALTER TABLE ADD COLUMN. */
  def: string;
};

const SQL_TYPES: Record<string, string> = {
  String: "TEXT",
  Boolean: "BOOLEAN",
  Int: "INTEGER",
  BigInt: "BIGINT",
  Float: "REAL",
  Decimal: "DECIMAL",
  DateTime: "DATETIME",
  Json: "JSONB",
  Bytes: "BLOB",
};

const REFERENTIAL_ACTIONS: Record<string, string> = {
  Cascade: "CASCADE",
  Restrict: "RESTRICT",
  NoAction: "NO ACTION",
  SetNull: "SET NULL",
  SetDefault: "SET DEFAULT",
};

type Attr = { name: string; args: string };

type Field = {
  name: string;
  type: string;
  list: boolean;
  optional: boolean;
  attrs: Attr[];
};

type Model = {
  name: string;
  table: string;
  fields: Field[];
  blockAttrs: Attr[];
};

/* ───────────────────────────── parsing ───────────────────────────── */

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => {
      const i = line.indexOf("//");
      return i === -1 ? line : line.slice(0, i);
    })
    .join("\n");
}

/** Index of the ")" that closes the "(" at `open`, ignoring parentheses inside quotes. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  throw new Error(`Unbalanced parentheses in: ${text}`);
}

function parseAttrs(text: string): Attr[] {
  const attrs: Attr[] = [];
  const re = /@@?(\w+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const full = m[0];
    const after = re.lastIndex;
    let args = "";
    if (text[after] === "(") {
      const end = closingParen(text, after);
      args = text.slice(after + 1, end);
      re.lastIndex = end + 1;
    }
    attrs.push({ name: full.startsWith("@@") ? `@@${m[1]}` : `@${m[1]}`, args });
  }
  return attrs;
}

/** The first plain string argument, e.g. @map("user") → user. */
function stringArg(args: string): string | null {
  const m = /^\s*"((?:[^"\\]|\\.)*)"/.exec(args);
  return m ? m[1] : null;
}

/** A named argument's raw value, e.g. namedArg("fields: [a], onDelete: Cascade", "onDelete") → "Cascade". */
function namedArg(args: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*:\\s*(\\[[^\\]]*\\]|"[^"]*"|[\\w.()]+)`).exec(args);
  return m ? m[1] : null;
}

function nameList(raw: string): string[] {
  return raw
    .replace(/[\[\]]/g, "")
    .split(",")
    .map((s) => s.trim().replace(/\(.*\)$/, "")) // drop index options like (sort: Desc)
    .filter(Boolean);
}

function parseSchema(src: string): { models: Model[]; enums: Set<string> } {
  const text = stripComments(src);
  const enums = new Set<string>();
  const modelNames = new Set<string>();
  for (const m of text.matchAll(/^\s*(model|enum)\s+(\w+)\s*\{/gm)) {
    (m[1] === "enum" ? enums : modelNames).add(m[2]);
  }

  const models: Model[] = [];
  for (const block of text.matchAll(/^\s*model\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm)) {
    const [, name, body] = block;
    const fields: Field[] = [];
    const blockAttrs: Attr[] = [];

    for (const raw of body.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("@@")) {
        blockAttrs.push(...parseAttrs(line));
        continue;
      }
      const f = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
      if (!f) throw new Error(`Can't read line in model ${name}: ${line}`);
      fields.push({
        name: f[1],
        type: f[2],
        list: Boolean(f[3]),
        optional: Boolean(f[4]),
        attrs: parseAttrs(f[5]),
      });
    }

    const map = blockAttrs.find((a) => a.name === "@@map");
    const table = (map && stringArg(map.args)) || name;
    models.push({ name, table, fields, blockAttrs });
  }

  // Refuse anything we'd otherwise ignore without telling anyone.
  for (const model of models) {
    for (const f of model.fields) {
      if (!SQL_TYPES[f.type] && !enums.has(f.type) && !modelNames.has(f.type)) {
        throw new Error(`Unsupported type ${f.type} (${model.name}.${f.name})`);
      }
    }
    for (const a of model.blockAttrs) {
      if (!["@@map", "@@unique", "@@index"].includes(a.name)) {
        throw new Error(`Unsupported attribute ${a.name} on model ${model.name}`);
      }
    }
  }
  return { models, enums };
}

/* ───────────────────────────── generation ───────────────────────────── */

const isRelation = (f: Field, models: Model[]) =>
  f.list || models.some((m) => m.name === f.type);

function columnName(f: Field): string {
  const map = f.attrs.find((a) => a.name === "@map");
  return (map && stringArg(map.args)) || f.name;
}

function defaultSql(f: Field, enums: Set<string>): string {
  const attr = f.attrs.find((a) => a.name === "@default");
  if (!attr) return "";
  const v = attr.args.trim();
  if (v === "now()") return " DEFAULT CURRENT_TIMESTAMP";
  if (/^(cuid|uuid|nanoid|ulid)\(/.test(v) || v === "autoincrement()") return "";
  if (v === "true" || v === "false" || /^-?\d+(\.\d+)?$/.test(v)) return ` DEFAULT ${v}`;
  const str = stringArg(v);
  if (str !== null) return ` DEFAULT '${str.replace(/'/g, "''")}'`;
  if (enums.has(f.type) && /^\w+$/.test(v)) return ` DEFAULT '${v}'`;
  throw new Error(`Unsupported @default(${v}) on ${f.name}`);
}

function columnDef(f: Field, enums: Set<string>): ColumnDef {
  const name = columnName(f);
  const type = enums.has(f.type) ? "TEXT" : SQL_TYPES[f.type];
  const isId = f.attrs.some((a) => a.name === "@id");
  const def =
    `"${name}" ${type}` +
    (f.optional ? "" : " NOT NULL") +
    (isId ? " PRIMARY KEY" : "") +
    defaultSql(f, enums);
  return { name, def };
}

/** Maps a model's field names to its column names (they differ only with @map). */
function columnsOf(model: Model, fieldNames: string[]): string[] {
  return fieldNames.map((fn) => {
    const f = model.fields.find((x) => x.name === fn);
    if (!f) throw new Error(`Unknown field ${model.name}.${fn}`);
    return columnName(f);
  });
}

function foreignKeys(model: Model, models: Model[]): string[] {
  const out: string[] = [];
  for (const f of model.fields) {
    const rel = f.attrs.find((a) => a.name === "@relation");
    const fieldsRaw = rel && namedArg(rel.args, "fields");
    if (!rel || !fieldsRaw) continue; // the other side of a relation owns the column

    const target = models.find((m) => m.name === f.type);
    if (!target) throw new Error(`Relation ${model.name}.${f.name} points at unknown model`);

    const own = nameList(fieldsRaw);
    const refs = nameList(namedArg(rel.args, "references") ?? "");
    const cols = columnsOf(model, own);
    const refCols = columnsOf(target, refs);

    const anyOptional = own.some((fn) => model.fields.find((x) => x.name === fn)?.optional);
    const del = namedArg(rel.args, "onDelete");
    const upd = namedArg(rel.args, "onUpdate");
    const onDelete = del ? REFERENTIAL_ACTIONS[del] : anyOptional ? "SET NULL" : "RESTRICT";
    const onUpdate = upd ? REFERENTIAL_ACTIONS[upd] : "CASCADE";
    if (!onDelete || !onUpdate) throw new Error(`Unknown referential action on ${model.name}.${f.name}`);

    const quote = (xs: string[]) => xs.map((x) => `"${x}"`).join(", ");
    out.push(
      `  CONSTRAINT "${model.table}_${cols.join("_")}_fkey" FOREIGN KEY (${quote(cols)}) ` +
        `REFERENCES "${target.table}" (${quote(refCols)}) ON DELETE ${onDelete} ON UPDATE ${onUpdate}`,
    );
  }
  return out;
}

function indexes(model: Model): string[] {
  const out: string[] = [];
  const make = (unique: boolean, cols: string[], customName: string | null) => {
    const name = customName ?? `${model.table}_${cols.join("_")}_${unique ? "key" : "idx"}`;
    out.push(
      `CREATE ${unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${name}" ON "${model.table}"(${cols
        .map((c) => `"${c}"`)
        .join(", ")});`,
    );
  };

  for (const f of model.fields) {
    if (f.attrs.some((a) => a.name === "@unique")) make(true, [columnName(f)], null);
  }
  // Unique constraints first, then plain indexes — each in the order they are written.
  for (const kind of ["@@unique", "@@index"] as const) {
    for (const a of model.blockAttrs.filter((x) => x.name === kind)) {
      const list = /^\s*(\[[^\]]*\])/.exec(a.args)?.[1] ?? namedArg(a.args, "fields");
      if (!list) throw new Error(`Can't read ${kind}(${a.args}) on ${model.name}`);
      const custom = namedArg(a.args, "map");
      make(kind === "@@unique", columnsOf(model, nameList(list)), custom ? custom.replace(/"/g, "") : null);
    }
  }
  return out;
}

function load() {
  const src = readFileSync(join(process.cwd(), "prisma", "schema.prisma"), "utf8");
  return parseSchema(src);
}

/** Every CREATE TABLE and CREATE INDEX needed for the schema; safe to run repeatedly (IF NOT EXISTS). */
export function buildSchemaSql(): string {
  const { models, enums } = load();

  const tables = models.map((model) => {
    const cols = model.fields
      .filter((f) => !isRelation(f, models))
      .map((f) => `  ${columnDef(f, enums).def}`);
    const body = [...cols, ...foreignKeys(model, models)].join(",\n");
    return `CREATE TABLE IF NOT EXISTS "${model.table}" (\n${body}\n);`;
  });

  const idx = models.flatMap(indexes);
  return `${tables.join("\n\n")}\n\n${idx.join("\n")}\n`;
}

/** table name → its columns, so a database made from an older schema can be topped up with ALTER TABLE. */
export function listColumns(): Map<string, ColumnDef[]> {
  const { models, enums } = load();
  return new Map(
    models.map((model) => [
      model.table,
      model.fields.filter((f) => !isRelation(f, models)).map((f) => columnDef(f, enums)),
    ]),
  );
}

/* ───────────────────────────── CLI: npm run db:sql ───────────────────────────── */

const HEADER =
  "-- Generated by scripts/schema-sql.ts from prisma/schema.prisma.\n" +
  "-- Do not edit by hand — change the schema and run `npm run db:sql`.\n\n";

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/schema-sql.ts")) {
  const target = join(process.cwd(), "prisma", "schema.sql");
  writeFileSync(target, HEADER + buildSchemaSql());
  console.log(`✓ Wrote ${target}`);
}
