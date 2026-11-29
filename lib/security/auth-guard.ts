import { APIError, type BetterAuthOptions } from "better-auth";
import { createAuthMiddleware, getIp } from "better-auth/api";
import { phoneNumber as phoneNumberPlugin } from "better-auth/plugins";

import { toIranMobileE164 } from "./phone";
import { validatePersonName } from "./names";
import { issuePowChallenge, verifyPowSolution, POW_TTL_MS, type PowChallenge } from "./pow";
import { consume, peekCount, purgeExpired, type Rule } from "./throttle";

/**
 * Everything security-related about phone sign-up / sign-in lives here, so
 * that the production config (lib/auth.ts) and the automated tests build
 * the SAME thing.
 *
 * Layers (cheapest first):
 *   1. strict input validation (Iranian mobile only, safe names)
 *   2. honeypot field
 *   3. self-hosted proof-of-work, signed + single-use
 *   4. per-IP attempt caps          (best-effort: depends on IP detection)
 *   5. login/register existence rules
 *   6. per-phone SMS caps           (cooldown, hourly, daily)
 *   7. global SMS circuit-breaker   (caps the money an attacker can burn)
 *   8. OTP expiry + attempt limit   (Better Auth) + per-phone/IP verify caps
 *   9. every other auth endpoint disabled; accounts only via verified OTP
 */

export type Limits = {
  powBaseBits: number;
  ipSend: Rule[];
  phoneSend: Rule[];
  globalSmsPerHour: number;
  ipVerify: Rule[];
  phoneVerify: Rule[];
};

export const DEFAULT_LIMITS: Limits = {
  powBaseBits: 18,
  // Attempts to request a code per IP (mobile networks in Iran share IPs
  // behind CGNAT, so these are deliberately not tiny).
  ipSend: [
    { windowSec: 600, max: 15 },
    { windowSec: 3600, max: 40 },
    { windowSec: 86400, max: 120 },
  ],
  // SMS actually sent to one phone number.
  phoneSend: [
    { windowSec: 90, max: 1 },
    { windowSec: 3600, max: 5 },
    { windowSec: 86400, max: 12 },
  ],
  globalSmsPerHour: 200,
  ipVerify: [{ windowSec: 600, max: 60 }],
  phoneVerify: [{ windowSec: 900, max: 10 }],
};

export type SecurityConfig = {
  /**
   * BETTER_AUTH_SECRET — also keys the proof-of-work signatures. A getter,
   * read on every request: the Docker build has no .env, so reading it at
   * import time would capture an empty value.
   */
  secret: () => string | undefined;
  production: boolean;
  /** Delivers the OTP. Must resolve {success:false} (not throw) on provider failure. */
  sendOtp: (phone: string, code: string) => Promise<{ success: boolean }>;
  limits?: Partial<Limits>;
  /** Header names to read the client IP from, in order (default ["x-forwarded-for"]). */
  ipHeaders?: string[];
  /** CIDR ranges of proxies/CDNs whose forwarding headers may be trusted. */
  trustedProxies?: string[];
  /** Injectable clock for tests. */
  now?: () => number;
};

const SEND = "/phone-number/send-otp";
const VERIFY = "/phone-number/verify";

/** Endpoints this storefront never uses → switched off (404) at the HTTP layer. */
export const DISABLED_PATHS = [
  "/sign-in/email",
  "/sign-up/email",
  "/sign-in/phone-number",
  "/sign-in/social",
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  "/change-email",
  "/send-verification-email",
  "/verify-email",
  "/verify-password",
  "/delete-user",
  "/delete-user/callback",
  "/link-social",
  "/unlink-account",
  "/get-access-token",
  "/refresh-token",
  "/list-accounts",
  "/account-info",
  "/update-user",
  "/update-session",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
];

// ── helpers ───────────────────────────────────────────────────────────────

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function fa(n: number): string {
  return String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

function faDuration(sec: number): string {
  if (sec < 60) return `${fa(Math.max(1, Math.ceil(sec)))} ثانیه`;
  if (sec < 3600) return `${fa(Math.ceil(sec / 60))} دقیقه`;
  return `${fa(Math.ceil(sec / 3600))} ساعت`;
}

function maskPhone(phone: string): string {
  return phone.length > 8 ? `${phone.slice(0, 6)}***${phone.slice(-3)}` : "***";
}

function fail(
  status: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT" | "TOO_MANY_REQUESTS" | "SERVICE_UNAVAILABLE",
  code: string,
  message: string,
  retryAfterSec?: number,
): APIError {
  return new APIError(
    status,
    { code, message },
    retryAfterSec ? { "Retry-After": String(retryAfterSec) } : undefined,
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Per-IP rules only run once the operator has told us where the real
 * visitor IP lives (AUTH_IP_HEADERS). Behind a CDN + reverse proxy the
 * default header usually carries the CDN's edge IP, so every visitor behind
 * one edge would share one counter and real customers could be locked out.
 * Until it is configured, protection rests on proof-of-work and the
 * per-phone and global caps, which never depend on the IP.
 */
export function isIpTrusted(cfg: Pick<SecurityConfig, "ipHeaders">): boolean {
  return Boolean(cfg.ipHeaders && cfg.ipHeaders.length > 0);
}

/** Fails CLOSED: with a missing/weak secret in production, proof-of-work would be forgeable. */
export function requireSecret(cfg: Pick<SecurityConfig, "secret" | "production">): string {
  const s = cfg.secret();
  if (cfg.production && (!s || s.length < 32)) {
    console.error("[auth-guard] BETTER_AUTH_SECRET is missing or shorter than 32 characters — refusing to serve auth requests.");
    throw new Error("Server misconfigured");
  }
  return s || "dev-only-insecure-secret-hashor-0000";
}

// ── the factory ───────────────────────────────────────────────────────────

export function createSecureAuthParts(cfg: SecurityConfig) {
  const limits: Limits = { ...DEFAULT_LIMITS, ...cfg.limits };
  const now = cfg.now ?? Date.now;
  const secret = () => requireSecret(cfg);
  const ipTrusted = isIpTrusted(cfg);

  const ipAddress = {
    ipAddressHeaders: cfg.ipHeaders?.length ? cfg.ipHeaders : ["x-forwarded-for"],
    trustedProxies: cfg.trustedProxies?.length ? cfg.trustedProxies : undefined,
    ipv6Subnet: 64,
  };

  type AuthCtx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];
  type Adapter = AuthCtx["context"]["adapter"];

  function clientIp(ctx: AuthCtx): string | null {
    if (!ipTrusted) return null;
    const source = ctx.request ?? ctx.headers;
    if (!source) return null;
    return getIp(source, ctx.context.options);
  }

  function tooMany(r: { retryAfterSec: number; rule: Rule }, kind: "ip" | "phone" | "verify") {
    const wait = faDuration(r.retryAfterSec);
    if (kind === "phone") {
      return r.rule.windowSec <= 120
        ? fail("TOO_MANY_REQUESTS", "OTP_COOLDOWN", `کد قبلاً ارسال شده است. ${wait} دیگر می‌توانید کد جدید بگیرید.`, r.retryAfterSec)
        : fail("TOO_MANY_REQUESTS", "OTP_LIMIT", `تعداد درخواست کد برای این شماره زیاد بوده است. ${wait} دیگر دوباره تلاش کنید.`, r.retryAfterSec);
    }
    if (kind === "verify") {
      return fail("TOO_MANY_REQUESTS", "VERIFY_LOCKED", `تعداد تلاش‌های ناموفق زیاد بوده است. ${wait} دیگر دوباره تلاش کنید.`, r.retryAfterSec);
    }
    return fail("TOO_MANY_REQUESTS", "RATE_LIMITED", `تعداد درخواست‌ها زیاد است. ${wait} دیگر دوباره تلاش کنید.`, r.retryAfterSec);
  }

  // ── POST /phone-number/send-otp ────────────────────────────────────────
  async function guardSend(ctx: AuthCtx) {
    const adapter: Adapter = ctx.context.adapter;
    const body = asRecord(ctx.body);

    const purpose = body.purpose;
    if (purpose !== "login" && purpose !== "register") {
      throw fail("BAD_REQUEST", "INVALID_REQUEST", "درخواست نامعتبر است.");
    }
    // Honeypot: a field real users never see or fill. (Named so browser
    // autofill has no reason to touch it.)
    if (typeof body.trap === "string" && body.trap !== "") {
      throw fail("BAD_REQUEST", "INVALID_REQUEST", "درخواست نامعتبر است.");
    }
    const phone = toIranMobileE164(body.phoneNumber);
    if (!phone) {
      throw fail("BAD_REQUEST", "INVALID_PHONE", "شماره موبایل معتبر نیست. نمونه: ۰۹۱۲۳۴۵۶۷۸۹");
    }

    // Proof of work (CPU-only check first, then one DB write to make it single-use).
    const pow = asRecord(body.pow);
    const check = verifyPowSolution(secret(), pow.challenge, pow.counter, now());
    if (!check.ok) {
      throw check.reason === "expired"
        ? fail("BAD_REQUEST", "POW_EXPIRED", "اعتبار بررسی امنیتی تمام شد. دوباره تلاش کنید.")
        : fail("BAD_REQUEST", "POW_INVALID", "بررسی امنیتی ناموفق بود. صفحه را رفرش کنید.");
    }
    const once = await consume(adapter, `pow:${check.nonce}`, [{ windowSec: Math.ceil(POW_TTL_MS / 1000) + 60, max: 1 }], {
      giveBackOnReject: false,
      now: now(),
    });
    if (!once.ok) {
      throw fail("BAD_REQUEST", "POW_INVALID", "بررسی امنیتی ناموفق بود. صفحه را رفرش کنید.");
    }

    void purgeExpired(adapter, now()).catch(() => {});

    // Per-IP attempt cap. Rejected attempts keep counting (hammering extends the block).
    const ip = clientIp(ctx);
    if (ip) {
      const r = await consume(adapter, `ip-send:${ip}`, limits.ipSend, { giveBackOnReject: false, now: now() });
      if (!r.ok) throw tooMany(r, "ip");
    }

    // Existence rules.
    const user = await adapter.findOne<{ id: string }>({
      model: "user",
      where: [{ field: "phoneNumber", value: phone }],
      select: ["id"],
    });
    if (purpose === "login" && !user) {
      throw fail("NOT_FOUND", "PHONE_NOT_REGISTERED", "این شماره هنوز ثبت‌نام نکرده است. لطفاً ابتدا ثبت‌نام کنید.");
    }
    if (purpose === "register") {
      if (user) {
        throw fail("CONFLICT", "PHONE_ALREADY_REGISTERED", "این شماره قبلاً ثبت‌نام کرده است. لطفاً وارد شوید.");
      }
      if (!validatePersonName(body.firstName, body.lastName)) {
        throw fail("BAD_REQUEST", "INVALID_NAME", "نام و نام‌خانوادگی را فقط با حروف و حداقل ۲ حرف وارد کنید.");
      }
    }

    // Per-phone SMS caps. A rejected attempt is given back so an attacker
    // can't extend a victim's lock-out by hammering.
    const perPhone = await consume(adapter, `phone-send:${phone}`, limits.phoneSend, { giveBackOnReject: true, now: now() });
    if (!perPhone.ok) throw tooMany(perPhone, "phone");

    // Global circuit-breaker: caps the money an attacker can burn.
    const global = await consume(adapter, "sms-global", [{ windowSec: 3600, max: limits.globalSmsPerHour }], {
      giveBackOnReject: true,
      now: now(),
    });
    if (!global.ok) {
      console.error(`[auth-guard] GLOBAL SMS CAP (${limits.globalSmsPerHour}/hour) reached — possible abuse. Request for ${maskPhone(phone)} refused.`);
      throw fail("SERVICE_UNAVAILABLE", "SMS_CAPACITY", "ارسال پیامک موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.", global.retryAfterSec);
    }

    // The plugin only ever sees the normalised phone — nothing else from the client.
    return { context: { ...ctx, body: { phoneNumber: phone } } };
  }

  // ── POST /phone-number/verify ──────────────────────────────────────────
  async function guardVerify(ctx: AuthCtx) {
    const adapter: Adapter = ctx.context.adapter;
    const body = asRecord(ctx.body);

    const phone = toIranMobileE164(body.phoneNumber);
    const code = typeof body.code === "string" ? body.code : "";
    if (!phone || !/^\d{6}$/.test(code)) {
      throw fail("BAD_REQUEST", "INVALID_CODE_FORMAT", "کد تأیید باید ۶ رقم باشد.");
    }
    // Phone-number changes and "verify without session" aren't part of this product.
    if (body.updatePhoneNumber || body.disableSession) {
      throw fail("BAD_REQUEST", "INVALID_REQUEST", "درخواست نامعتبر است.");
    }

    // Guessing limits (on top of Better Auth's own 3-attempts-per-code rule).
    const ip = clientIp(ctx);
    if (ip) {
      const r = await consume(adapter, `ip-verify:${ip}`, limits.ipVerify, { giveBackOnReject: false, now: now() });
      if (!r.ok) throw tooMany(r, "verify");
    }
    const r = await consume(adapter, `phone-verify:${phone}`, limits.phoneVerify, { giveBackOnReject: false, now: now() });
    if (!r.ok) throw tooMany(r, "verify");

    const user = await adapter.findOne<{ id: string }>({
      model: "user",
      where: [{ field: "phoneNumber", value: phone }],
      select: ["id"],
    });

    const clean: Record<string, unknown> = { phoneNumber: phone, code };
    if (!user) {
      // Account creation: names are mandatory and validated BEFORE the OTP
      // is consumed (so a bad request can't burn a valid code).
      const name = validatePersonName(body.firstName, body.lastName);
      if (!name) {
        const hasAny = body.firstName !== undefined || body.lastName !== undefined;
        throw hasAny
          ? fail("BAD_REQUEST", "INVALID_NAME", "نام و نام‌خانوادگی را فقط با حروف و حداقل ۲ حرف وارد کنید.")
          : fail("NOT_FOUND", "PHONE_NOT_REGISTERED", "این شماره هنوز ثبت‌نام نکرده است. لطفاً ابتدا ثبت‌نام کنید.");
      }
      clean.firstName = name.first;
      clean.lastName = name.last;
    }
    return { context: { ...ctx, body: clean } };
  }

  // ── Better Auth option fragments ───────────────────────────────────────
  const options = {
    // No passwords anywhere: the only way in is a verified SMS code.
    emailAndPassword: { enabled: false },
    disabledPaths: DISABLED_PATHS,

    advanced: {
      useSecureCookies: cfg.production,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" as const, secure: cfg.production },
      ipAddress,
    },

    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24,
    },

    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        // Polled by the header on every page — must never be throttled.
        "/get-session": false as const,
        // Tight only when the real visitor IP is known; otherwise visitors
        // behind one CDN edge would share these counters.
        "/phone-number/send-otp": { window: 60, max: ipTrusted ? 5 : 30 },
        "/phone-number/verify": { window: 60, max: ipTrusted ? 10 : 60 },
        "/sign-out": { window: 60, max: ipTrusted ? 10 : 30 },
      },
    },

    user: {
      additionalFields: {
        role: {
          type: "string" as const,
          defaultValue: "CUSTOMER",
          input: false, // never settable from a public request
        },
      },
    },

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === SEND) return guardSend(ctx);
        if (ctx.path === VERIFY) return guardVerify(ctx);
      }),
    },

    databaseHooks: {
      user: {
        create: {
          // Defence in depth: the ONLY way a user row may be created is a
          // verified phone OTP carrying a valid first + last name. Anything
          // else (a future endpoint, a plugin, a bug) is refused here.
          before: async (user: Record<string, unknown>, ctx?: { path?: string; body?: unknown } | null) => {
            if (ctx?.path !== VERIFY) return false;
            const body = asRecord(ctx.body);
            const name = validatePersonName(body.firstName, body.lastName);
            if (!name) {
              throw fail("BAD_REQUEST", "INVALID_NAME", "نام و نام‌خانوادگی را فقط با حروف و حداقل ۲ حرف وارد کنید.");
            }
            return { data: { ...user, name: name.full, role: "CUSTOMER" } };
          },
        },
      },
    },
  } satisfies Partial<BetterAuthOptions>;

  const phonePlugin = phoneNumberPlugin({
    otpLength: 6,
    expiresIn: 300, // 5 minutes
    allowedAttempts: 3,
    phoneNumberValidator: (phone) => toIranMobileE164(phone) === phone,
    sendOTP: async ({ phoneNumber, code }) => {
      const result = await cfg.sendOtp(phoneNumber, code);
      if (!result.success) {
        throw fail("SERVICE_UNAVAILABLE", "SMS_SEND_FAILED", "ارسال پیامک ناموفق بود. چند لحظه بعد دوباره تلاش کنید.");
      }
    },
    signUpOnVerification: {
      // Better Auth's user model needs an email: a non-routable placeholder
      // nobody ever sees.
      getTempEmail: (phone) => `${phone.replace(/\D/g, "")}@hashor-phone.local`,
      getTempName: (phone) => phone, // replaced by the real name in the DB hook above
    },
  });

  return { options, phonePlugin };
}

/**
 * Proof-of-work difficulty rises for sources that already made many
 * attempts recently. Used by the /api/auth-pow route.
 */
export async function issueChallengeFor(
  cfg: Pick<SecurityConfig, "secret" | "production" | "limits" | "now">,
  adapter: Parameters<typeof peekCount>[0],
  ip: string | null,
): Promise<PowChallenge> {
  const base = { ...DEFAULT_LIMITS, ...cfg.limits }.powBaseBits;
  const now = cfg.now?.() ?? Date.now();
  let bits = base;
  if (ip) {
    const attempts = await peekCount(adapter, `ip-send:${ip}`, 3600, now);
    if (attempts >= 25) bits = base + 4;
    else if (attempts >= 10) bits = base + 2;
  }
  return issuePowChallenge(requireSecret(cfg), bits, now);
}
