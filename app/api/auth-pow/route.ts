import { NextResponse } from "next/server";
import { getIp } from "better-auth/api";

import { auth, securityConfig } from "@/lib/auth";
import { isIpTrusted, issueChallengeFor } from "@/lib/security/auth-guard";

// Issues a signed proof-of-work challenge for the login/register forms.
// Never cache: every visitor needs a fresh, unique challenge.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// Cheap in-process limiter so this endpoint can't be used to hammer the
// database (the real abuse limits live in the auth guard).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 60;
const hits = new Map<string, { n: number; resetAt: number }>();

function limited(ip: string): boolean {
  const now = Date.now();
  if (hits.size > 10_000) {
    for (const [key, v] of hits) if (v.resetAt <= now) hits.delete(key);
  }
  const entry = hits.get(ip);
  if (!entry || entry.resetAt <= now) {
    hits.set(ip, { n: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.n += 1;
  return entry.n > MAX_PER_WINDOW;
}

export async function GET(request: Request) {
  try {
    const ctx = await auth.$context;
    // Only trust the IP once AUTH_IP_HEADERS is configured (see auth-guard.ts).
    const ip = isIpTrusted(securityConfig) ? getIp(request, ctx.options) : null;

    if (ip && limited(ip)) {
      return NextResponse.json(
        { code: "RATE_LIMITED", message: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید." },
        { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } },
      );
    }

    const challenge = await issueChallengeFor(securityConfig, ctx.adapter, ip);
    return NextResponse.json(
      { challenge: challenge.challenge, bits: challenge.bits },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[auth-pow] could not issue challenge:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { code: "SERVER_ERROR", message: "خطای سرور. کمی بعد دوباره تلاش کنید." },
      { status: 500, headers: NO_STORE },
    );
  }
}
