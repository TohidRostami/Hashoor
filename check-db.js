require("dotenv").config();
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

console.log("TURSO_DATABASE_URL set? ", process.env.TURSO_DATABASE_URL ? "YES -> app uses Turso, not the local file" : "no");
const url = process.env.DATABASE_URL || "file:./prisma/dev.db";
const file = path.resolve(process.cwd(), url.replace(/^file:/, ""));
console.log("DATABASE_URL =", url);
console.log("resolved file:", file, "| exists:", fs.existsSync(file));
if (fs.existsSync(file)) {
  const db = new Database(file, { readonly: true });
  const has = (t, c) =>
    db.prepare("SELECT 1 FROM pragma_table_info('" + t + "') WHERE name = ?").get(c) ? "present" : "MISSING";
  console.log("product.materialCare:", has("product", "materialCare"));
  console.log("user.birthDate:      ", has("user", "birthDate"));
}
