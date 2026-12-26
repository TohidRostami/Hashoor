/**
 * Makes a phone number an ADMIN on your LOCAL database.
 *
 *   npm run make-admin -- 09121234567
 *   npm run make-admin -- 09121234567 --name="علی رضایی"
 *
 *  - If an account with that phone already exists → it is promoted to ADMIN
 *    (and its phone is marked verified).
 *  - If not → an ADMIN account is created for it. `--name="First Last"` is
 *    optional and only used in this case (default: «مدیر هاشور»).
 *
 * It only ever touches the local SQLite file (DATABASE_URL, default
 * ./prisma/dev.db) — never Turso / the live server — so it is safe to run on
 * your own machine. Output is plain ASCII on purpose (Windows terminals
 * garble Persian).
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../lib/generated/prisma";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { toIranMobileE164 } from "../lib/security/phone";
import { validatePersonName } from "../lib/security/names";

// tsx does not read .env by itself (Next.js does) — load it here, without
// overriding anything already set in the shell.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    /* no such file — fine */
  }
}

function fail(message: string): never {
  console.error("\nERROR: " + message + "\n");
  process.exit(1);
}

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const rawPhone = process.argv.slice(2).find((a) => !a.startsWith("--"));
const phone = toIranMobileE164(rawPhone);
if (!phone) {
  fail(
    "Give an Iranian mobile number, e.g.\n       npm run make-admin -- 09121234567",
  );
}

const databaseUrl = process.env.DATABASE_URL ?? "file:./prisma/dev.db";
if (!databaseUrl.startsWith("file:")) {
  fail(
    `DATABASE_URL is "${databaseUrl.split("?")[0]}", which is not a local SQLite file.\n` +
      '       This script only works on a local file such as "file:./prisma/dev.db".',
  );
}
const dbFile = path.resolve(databaseUrl.slice("file:".length));
if (!fs.existsSync(dbFile)) {
  fail(
    `Local database not found: ${dbFile}\n` +
      "       Create it first with:  npm run db:apply   (or  npm run db:push)",
  );
}

if (process.env.TURSO_DATABASE_URL) {
  console.log(
    "NOTE: TURSO_DATABASE_URL is set in your env, but this script ignores it and only edits the local file.",
  );
}
console.log("Database: " + dbFile);

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
});

async function main() {
  const existing = await prisma.user.findUnique({
    where: { phoneNumber: phone! },
  });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { role: "ADMIN", phoneNumberVerified: true },
    });
    console.log(
      `\nDone: the account for ${phone} (${existing.name}) is now ADMIN` +
        (existing.role === "ADMIN" ? " (it already was)." : "."),
    );
  } else {
    const rawName = (option("name") ?? "مدیر هاشور").trim();
    const space = rawName.indexOf(" ");
    const name =
      space > 0
        ? validatePersonName(rawName.slice(0, space), rawName.slice(space + 1))
        : null;
    if (!name) {
      fail(
        '--name must be "First Last" (letters only, 2 to 30 characters each, separated by one space).',
      );
    }
    await prisma.user.create({
      data: {
        name: name.full,
        email: phone!.replace(/\D/g, "") + "@hashor-phone.local",
        emailVerified: false,
        phoneNumber: phone!,
        phoneNumberVerified: true,
        role: "ADMIN",
      },
    });
    console.log(`\nDone: created a new ADMIN account for ${phone}.`);
  }

  console.log(
    [
      "",
      "Next:",
      "  1. npm run dev",
      "  2. open http://localhost:3000/login and enter this phone number",
      "  3. the login code is printed in the terminal where `npm run dev` runs:",
      "       [SMS · DEV MODE] -> " + phone + " : code ...",
      "     (a real SMS is sent only if SMSIR_API_KEY is set in your .env)",
      "  4. then open http://localhost:3000/admin",
      "If you were already logged in with this number, log out and in again.",
      "",
    ].join("\n"),
  );
}

main()
  .catch((err) => {
    const text = String(err?.message ?? err);
    if (err?.code === "P2021" || /no such table|does not exist/i.test(text)) {
      fail("The database has no tables yet. Run:  npm run db:apply");
    }
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
