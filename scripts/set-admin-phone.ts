/**
 * Phone-only login means every account — including the admin — signs in with
 * an SMS code. This one-off script gives an account a verified phone number
 * and the ADMIN role so it can do that.
 *
 * Attach a phone to an EXISTING account (e.g. the admin created before
 * phone-only login):
 *   docker compose exec app npx tsx scripts/set-admin-phone.ts \
 *     --email=admin@gmail.com --phone=09121234567
 *
 * Or create / promote an admin straight from a phone number:
 *   docker compose exec app npx tsx scripts/set-admin-phone.ts \
 *     --phone=09121234567 --name="Ali Rezaei" --create
 *
 * Output is ASCII on purpose (VNC consoles garble Persian).
 */
import { PrismaClient } from "../lib/generated/prisma";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { toIranMobileE164 } from "../lib/security/phone";
import { validatePersonName } from "../lib/security/names";

const adapter = new PrismaBetterSqlite3({
  url: process.env.DATABASE_URL ?? "file:./prisma/dev.db",
});
const prisma = new PrismaClient({ adapter });

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const phone = toIranMobileE164(arg("phone"));
  if (!phone) {
    console.error("Missing or invalid --phone (Iranian mobile, e.g. 09121234567).");
    process.exit(1);
  }

  const email = arg("email");
  const create = process.argv.includes("--create");
  const holder = await prisma.user.findUnique({ where: { phoneNumber: phone } });

  // 1) Promote / attach by email.
  if (email) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      console.error("No user with that email.");
      process.exit(1);
    }
    if (holder && holder.id !== user.id) {
      console.error("That phone number already belongs to a different account.");
      process.exit(1);
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { phoneNumber: phone, phoneNumberVerified: true, role: "ADMIN" },
    });
    console.log("Done: " + email + " can now log in with " + phone + " (role ADMIN).");
    return;
  }

  // 2) The phone already has an account → just make it ADMIN.
  if (holder) {
    await prisma.user.update({ where: { id: holder.id }, data: { role: "ADMIN" } });
    console.log("Done: account for " + phone + " is now ADMIN.");
    return;
  }

  // 3) Brand-new admin from a phone number.
  if (!create) {
    console.error("No account has that phone. Pass --email=... to attach it, or --create --name=... to create one.");
    process.exit(1);
  }
  const rawName = (arg("name") ?? "").trim();
  const space = rawName.indexOf(" ");
  const name = space > 0 ? validatePersonName(rawName.slice(0, space), rawName.slice(space + 1)) : null;
  if (!name) {
    console.error('--name must be "First Last" (letters only, at least 2 characters each).');
    process.exit(1);
  }
  await prisma.user.create({
    data: {
      name: name.full,
      email: phone.replace(/\D/g, "") + "@hashor-phone.local",
      emailVerified: false,
      phoneNumber: phone,
      phoneNumberVerified: true,
      role: "ADMIN",
    },
  });
  console.log("Done: created ADMIN account for " + phone + ".");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
