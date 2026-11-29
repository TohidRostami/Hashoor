"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { toPersianDigits } from "@/lib/format";
import { toIranMobileE164, toLatinDigits } from "@/lib/security/phone";
import { solvePow } from "@/lib/security/pow-solver";
import { safeRedirect } from "@/lib/security/redirect";

type Mode = "login" | "register";
type Pow = { challenge: string; counter: number };
type ApiError = { code?: string; message?: string; status?: number } | null | undefined;

const GENERIC_ERROR = "خطایی رخ داد. لطفاً دوباره تلاش کنید.";
const RESEND_SECONDS = 90;

// Better Auth's own error codes (English) → Persian.
const LOCAL_MESSAGES: Record<string, string> = {
  INVALID_OTP: "کد وارد شده صحیح نیست.",
  OTP_EXPIRED: "کد منقضی شده است. کد جدید دریافت کنید.",
  OTP_NOT_FOUND: "کدی برای این شماره پیدا نشد. دوباره کد بگیرید.",
  TOO_MANY_ATTEMPTS: "تعداد تلاش‌های اشتباه زیاد بود. کد جدید دریافت کنید.",
};

// Codes raised by our own server guard: their message is already a
// user-facing Persian sentence (it can include the exact wait time).
const SERVER_MESSAGE_CODES = new Set([
  "INVALID_PHONE",
  "INVALID_NAME",
  "PHONE_NOT_REGISTERED",
  "PHONE_ALREADY_REGISTERED",
  "RATE_LIMITED",
  "OTP_COOLDOWN",
  "OTP_LIMIT",
  "VERIFY_LOCKED",
  "SMS_CAPACITY",
  "SMS_SEND_FAILED",
  "INVALID_CODE_FORMAT",
  "INVALID_REQUEST",
]);

// After these the typed code is useless: clear it and ask for a new one.
const CODE_DEAD = new Set(["OTP_EXPIRED", "OTP_NOT_FOUND", "TOO_MANY_ATTEMPTS"]);

function messageFor(err: ApiError): string {
  if (!err) return GENERIC_ERROR;
  if (err.code && LOCAL_MESSAGES[err.code]) return LOCAL_MESSAGES[err.code];
  if (err.code && SERVER_MESSAGE_CODES.has(err.code) && err.message) return err.message;
  if (err.status === 429) return "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.";
  return GENERIC_ERROR;
}

/**
 * Proof-of-work runs in the background from the moment the form mounts,
 * so by the time the visitor has typed their details it is already solved
 * and sending the code feels instant. Each challenge is single-use; a
 * fresh one is pre-solved right after every use.
 */
function usePow() {
  const current = useRef<Promise<Pow & { at: number }> | null>(null);
  const controller = useRef<AbortController | null>(null);

  const start = useCallback(() => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    const job = (async () => {
      const res = await fetch("/api/auth-pow", { cache: "no-store", signal: ac.signal });
      if (!res.ok) throw new Error("pow-fetch-failed");
      const { challenge, bits } = (await res.json()) as { challenge: string; bits: number };
      const counter = await solvePow(challenge, bits, { signal: ac.signal });
      return { challenge, counter, at: Date.now() };
    })();
    job.catch(() => {}); // consumers handle failures; avoid unhandled-rejection noise
    current.current = job;
    return job;
  }, []);

  useEffect(() => {
    start();
    return () => controller.current?.abort();
  }, [start]);

  const take = useCallback(async (): Promise<Pow> => {
    let solved = await (current.current ?? start()).catch(() => null);
    // Missing (aborted / failed) or older than the server accepts → get a fresh one.
    if (!solved || Date.now() - solved.at > 4 * 60 * 1000) solved = await start();
    start(); // pre-solve the next one in the background
    return { challenge: solved.challenge, counter: solved.counter };
  }, [start]);

  return take;
}

export function PhoneAuthForm({
  mode,
  redirectTo,
  navigate = (url: string) => window.location.assign(url),
}: {
  mode: Mode;
  redirectTo?: string;
  /** Injectable for tests; production uses a hard navigation. */
  navigate?: (url: string) => void;
}) {
  const take = usePow();

  const [step, setStep] = useState<"details" | "code">("details");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [trap, setTrap] = useState(""); // honeypot — real users never see or fill it
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ text: string; code?: string } | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const busy = useRef(false);

  const counting = resendIn > 0;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [counting]);

  const target = safeRedirect(redirectTo);
  const redirectQuery = target === "/" ? "" : `?redirect=${encodeURIComponent(target)}`;

  /** Asks the server to SMS a code. Returns true when it was sent. */
  async function requestCode(): Promise<boolean> {
    const normalized = toIranMobileE164(phone);
    if (!normalized) {
      setError({ text: "شماره موبایل معتبر نیست. نمونه: ۰۹۱۲۳۴۵۶۷۸۹", code: "INVALID_PHONE" });
      return false;
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      let pow: Pow;
      try {
        pow = await take();
      } catch {
        setError({ text: "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید." });
        return false;
      }

      let retryAfter = 0;
      const res = await authClient.$fetch("/phone-number/send-otp", {
        method: "POST",
        body: {
          purpose: mode,
          phoneNumber: normalized,
          ...(mode === "register" ? { firstName, lastName } : {}),
          pow,
          trap,
        },
        onError: (ctx: { response: Response }) => {
          retryAfter = Number(ctx.response.headers.get("retry-after")) || 0;
        },
      });

      if (!res.error) {
        setSentTo(normalized);
        setResendIn(RESEND_SECONDS);
        return true;
      }

      const err = res.error as ApiError;
      // A stale/used challenge: silently retry once with the pre-solved next one.
      if ((err?.code === "POW_INVALID" || err?.code === "POW_EXPIRED") && attempt === 0) continue;

      if (err?.code === "OTP_COOLDOWN" && retryAfter > 0) setResendIn(retryAfter);
      setError({ text: messageFor(err), code: err?.code });
      return false;
    }
    setError({ text: "بررسی امنیتی ناموفق بود. صفحه را رفرش کنید." });
    return false;
  }

  async function handleDetails(e: FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    const sent = await requestCode();
    setLoading(false);
    busy.current = false;
    if (sent) {
      setCode("");
      setStep("code");
      toast.success("کد تأیید ارسال شد");
    }
  }

  async function verify(value: string) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);

    const res = await authClient.$fetch("/phone-number/verify", {
      method: "POST",
      body: {
        phoneNumber: sentTo,
        code: value,
        ...(mode === "register" ? { firstName, lastName } : {}),
      },
    });

    if (!res.error) {
      toast.success(mode === "register" ? "ثبت‌نام با موفقیت انجام شد" : "خوش آمدید");
      // Hard navigation: guarantees every part of the page sees the new session.
      navigate(target);
      return; // keep the form locked until the browser navigates away
    }

    const err = res.error as ApiError;
    setLoading(false);
    busy.current = false;
    setError({ text: messageFor(err), code: err?.code });
    if (err?.code && CODE_DEAD.has(err.code)) setCode("");
  }

  function handleCodeChange(e: ChangeEvent<HTMLInputElement>) {
    const digits = toLatinDigits(e.target.value).replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6) void verify(digits);
  }

  async function handleResend() {
    if (busy.current || counting) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    const sent = await requestCode();
    setLoading(false);
    busy.current = false;
    if (sent) {
      setCode("");
      toast.success("کد جدید ارسال شد");
    }
  }

  const switchLink =
    mode === "login" ? (
      <p className="text-center text-sm text-muted-foreground">
        حساب کاربری ندارید؟{" "}
        <Link
          href={`/register${redirectQuery}`}
          className="text-foreground underline underline-offset-4"
        >
          ثبت‌نام
        </Link>
      </p>
    ) : (
      <p className="text-center text-sm text-muted-foreground">
        قبلاً ثبت‌نام کرده‌اید؟{" "}
        <Link
          href={`/login${redirectQuery}`}
          className="text-foreground underline underline-offset-4"
        >
          ورود
        </Link>
      </p>
    );

  const errorBlock = error && (
    <div role="alert" className="flex flex-col gap-1 text-sm text-destructive">
      <p>{error.text}</p>
      {error.code === "PHONE_NOT_REGISTERED" && (
        <Link
          href={`/register${redirectQuery}`}
          className="w-fit text-foreground underline underline-offset-4"
        >
          رفتن به صفحه ثبت‌نام
        </Link>
      )}
      {error.code === "PHONE_ALREADY_REGISTERED" && (
        <Link
          href={`/login${redirectQuery}`}
          className="w-fit text-foreground underline underline-offset-4"
        >
          رفتن به صفحه ورود
        </Link>
      )}
    </div>
  );

  if (step === "details") {
    return (
      <form onSubmit={handleDetails} className="flex flex-col gap-4" noValidate>
        {mode === "register" && (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="firstName">نام</Label>
              <Input
                id="firstName"
                autoComplete="given-name"
                required
                maxLength={30}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lastName">نام خانوادگی</Label>
              <Input
                id="lastName"
                autoComplete="family-name"
                required
                maxLength={30}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="phone">شماره موبایل</Label>
          <Input
            id="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            placeholder="09xxxxxxxxx"
            required
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        {/* Honeypot: off-screen, not focusable, ignored by screen readers. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            لطفاً این فیلد را خالی بگذارید
            <input
              type="text"
              name="trap_field_x"
              tabIndex={-1}
              autoComplete="off"
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
            />
          </label>
        </div>

        {errorBlock}

        <Button type="submit" disabled={loading} className="mt-2">
          {loading ? "در حال ارسال..." : "ارسال کد تأیید"}
        </Button>
        {switchLink}
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void verify(code);
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code">کد تأیید</Label>
        <Input
          id="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          className="text-center tracking-[0.5em]"
          maxLength={6}
          required
          autoFocus
          value={code}
          onChange={handleCodeChange}
        />
        <p className="text-xs text-muted-foreground">
          کد ۶ رقمی به{" "}
          <span dir="ltr" className="font-nums">
            {toPersianDigits(sentTo.replace("+98", "0"))}
          </span>{" "}
          پیامک شد.
        </p>
      </div>

      {errorBlock}

      <Button type="submit" disabled={loading || code.length !== 6} className="mt-2">
        {loading
          ? "در حال بررسی..."
          : mode === "register"
            ? "تأیید و ساخت حساب"
            : "تأیید و ورود"}
      </Button>

      <button
        type="button"
        onClick={handleResend}
        disabled={loading || counting}
        className="text-sm text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
      >
        {counting
          ? `ارسال مجدد کد (${toPersianDigits(resendIn)} ثانیه)`
          : "ارسال مجدد کد"}
      </button>
      <button
        type="button"
        onClick={() => {
          setStep("details");
          setError(null);
          setCode("");
        }}
        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        تغییر شماره
      </button>
    </form>
  );
}
