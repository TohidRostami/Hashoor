import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { leadingZeroBits, MAX_POW_BITS } from "./pow-solver";

/**
 * Server side of the proof-of-work challenge. Fully self-hosted: no
 * third-party CAPTCHA, which matters because Google/Cloudflare services are
 * unreliable from Iranian servers.
 *
 * Challenge format:  v1.<expiresAt base36>.<bits>.<nonce>.<hmac>
 *  - stateless to ISSUE: authenticity comes from an HMAC keyed with a
 *    secret derived from BETTER_AUTH_SECRET;
 *  - single-use is enforced by the caller (auth-guard) recording the
 *    nonce in the database.
 */

const VERSION = "v1";
export const POW_TTL_MS = 5 * 60 * 1000;
export const POW_MIN_BITS = 12;

function sign(secret: string, payload: string): Buffer {
  return createHmac("sha256", secret).update(`hashor-pow|${payload}`).digest();
}

export type PowChallenge = { challenge: string; bits: number; expiresAt: number };

export function issuePowChallenge(
  secret: string,
  bits: number,
  now = Date.now(),
): PowChallenge {
  if (!Number.isInteger(bits) || bits < POW_MIN_BITS || bits > MAX_POW_BITS) {
    throw new Error("Invalid proof-of-work difficulty");
  }
  const expiresAt = now + POW_TTL_MS;
  const nonce = randomBytes(16).toString("base64url");
  const payload = `${VERSION}.${expiresAt.toString(36)}.${bits}.${nonce}`;
  const mac = sign(secret, payload).toString("base64url");
  return { challenge: `${payload}.${mac}`, bits, expiresAt };
}

export type PowCheck =
  | { ok: true; nonce: string; bits: number }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" | "bad_solution" };

export function verifyPowSolution(
  secret: string,
  challenge: unknown,
  counter: unknown,
  now = Date.now(),
  minBits = POW_MIN_BITS,
): PowCheck {
  if (typeof challenge !== "string" || challenge.length > 200) {
    return { ok: false, reason: "malformed" };
  }
  if (!Number.isInteger(counter) || (counter as number) < 0 || (counter as number) > 0xffffffff) {
    return { ok: false, reason: "malformed" };
  }
  const parts = challenge.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) {
    return { ok: false, reason: "malformed" };
  }
  const [, expRaw, bitsRaw, nonce, mac] = parts;
  if (!/^[0-9a-z]{1,12}$/.test(expRaw) || !/^\d{1,2}$/.test(bitsRaw)) {
    return { ok: false, reason: "malformed" };
  }
  const bits = Number(bitsRaw);
  const expiresAt = parseInt(expRaw, 36);
  if (!nonce || !mac || bits < minBits || bits > MAX_POW_BITS || !Number.isFinite(expiresAt)) {
    return { ok: false, reason: "malformed" };
  }

  const payload = `${VERSION}.${expRaw}.${bitsRaw}.${nonce}`;
  const expected = sign(secret, payload);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: "bad_signature" };
  }
  if (now > expiresAt) return { ok: false, reason: "expired" };

  const digest = createHash("sha256").update(`${challenge}:${counter}`).digest();
  if (leadingZeroBits(digest) < bits) return { ok: false, reason: "bad_solution" };

  return { ok: true, nonce, bits };
}
