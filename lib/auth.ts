import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";

import { prisma } from "@/lib/db";
import { sendOtpSms } from "@/lib/sms";
import {
  createSecureAuthParts,
  type SecurityConfig,
} from "@/lib/security/auth-guard";

function csv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * All sign-up / sign-in security (proof-of-work, rate limits, strict
 * validation, disabled endpoints, DB hooks) is built in
 * lib/security/auth-guard.ts and covered by automated tests there.
 *
 * Optional env vars (read at runtime, no rebuild needed):
 *   AUTH_IP_HEADERS            header(s) carrying the visitor IP, e.g. "x-forwarded-for"
 *   AUTH_TRUSTED_PROXIES       CIDR list of CDN/proxy ranges whose headers may be trusted
 *   AUTH_SMS_GLOBAL_HOURLY_CAP max OTP SMS per hour across the whole site (default 200)
 */
export const securityConfig: SecurityConfig = {
  // A getter: the Docker build has no .env, so this must be read per request.
  secret: () => process.env.BETTER_AUTH_SECRET,
  production: process.env.NODE_ENV === "production",
  sendOtp: sendOtpSms,
  // Leave unset until you've confirmed which header carries the real visitor
  // IP behind your CDN. Setting it switches the per-IP limits on.
  ipHeaders: csv(process.env.AUTH_IP_HEADERS),
  trustedProxies: csv(process.env.AUTH_TRUSTED_PROXIES),
  limits: {
    globalSmsPerHour: positiveInt(process.env.AUTH_SMS_GLOBAL_HOURLY_CAP, 200),
  },
};

const { options, phonePlugin } = createSecureAuthParts(securityConfig);

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "sqlite" }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,

  // Two live domains (haashor.com is canonical, haashor.ir 301-redirects
  // to it at the Caddy layer) both still need to be trusted here, since a
  // browser sitting on haashor.ir sends that as its Origin header on any
  // request made *before* the redirect completes.
  trustedOrigins: [
    "https://haashor.com",
    "https://www.haashor.com",
    "https://haashor.ir",
    "https://www.haashor.ir",
  ],

  ...options,

  plugins: [
    phonePlugin,
    nextCookies(), // must stay last — see Better Auth's Next.js integration docs
  ],
});

export type Session = typeof auth.$Infer.Session;
