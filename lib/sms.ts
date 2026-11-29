/**
 * SMS OTP delivery via sms.ir's Verify (template-based) send API — the
 * endpoint sms.ir specifically built for one-time codes, distinct from
 * their general-purpose bulk SMS sending. Reimplemented here with
 * native fetch rather than added as a dependency (the "sms-typescript"
 * package is just a thin wrapper around one fetch call) — the exact
 * base URL, endpoint path, and header name below were confirmed
 * directly from that package's own source code, not guessed.
 *
 * POST https://api.sms.ir/v1/send/verify/
 *
 * Setup on sms.ir's side (one-time, in their panel):
 *   1. برنامه‌نویسان ← قالب‌های ماژول ارسال سریع ← افزودن قالب
 *   2. متن قالب باید یک متغیر با # دورش داشته باشد، مثلاً:
 *      «کد ورود شما به هاشور: #code# است.»
 *   3. منتظر تأیید کارشناسان سامانه پیامک بمانید (چند دقیقه تا چند ساعت).
 *   4. بعد از تأیید، شناسه‌ی قالب (عدد قرمزرنگ انتهای قالب) را بردارید.
 *   5. کلید API را از «برنامه‌نویسان ← کلید وب‌سرویس» بردارید.
 *
 * Until SMSIR_API_KEY is set, OTP codes are only logged to the server
 * console — safe for local development, no SMS account or cost involved.
 */

const SMSIR_BASE_URL = "https://api.sms.ir";

type SendOtpResult = { success: boolean };

function isConfigured(): boolean {
  return Boolean(
    process.env.SMSIR_API_KEY && process.env.SMSIR_VERIFY_TEMPLATE_ID,
  );
}

// sms.ir expects a local-format number (09xxxxxxxxx), not E.164 — the
// rest of the app normalizes to +98 for storage/auth, so this is the
// one place that converts back for the provider's expected format.
function toLocalFormat(e164Phone: string): string {
  const digits = e164Phone.replace(/\D/g, "");
  if (digits.startsWith("98")) return `0${digits.slice(2)}`;
  return digits.startsWith("0") ? digits : `0${digits}`;
}

type VerifyParam = { name: string; value: string };

/** One POST to sms.ir's template ("verify") endpoint — shared by OTP and notification SMS. */
async function postVerify(
  phoneNumber: string,
  templateId: number,
  parameters: VerifyParam[],
): Promise<SendOtpResult> {
  const apiKey = process.env.SMSIR_API_KEY!;

  try {
    const res = await fetch(`${SMSIR_BASE_URL}/v1/send/verify/`, {
      method: "POST",
      // Never let a slow provider hang a request.
      signal: AbortSignal.timeout(10_000),
      headers: {
        "X-API-KEY": apiKey,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        mobile: toLocalFormat(phoneNumber),
        templateId,
        parameters,
      }),
    });

    if (!res.ok) {
      const errorBody = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      // Logged server-side for debugging. Parameter values (codes, names,
      // amounts) are never included, and the caller only ever sees a plain
      // success/failure boolean.
      console.error(
        `[sms.ir] send failed (template ${templateId}) — HTTP ${res.status}: ${errorBody?.message ?? "unknown error"}`,
      );
      return { success: false };
    }
    return { success: true };
  } catch (err) {
    console.error(
      "[sms.ir] request failed:",
      err instanceof Error ? err.message : err,
    );
    return { success: false };
  }
}

async function sendViaSmsIr(
  phoneNumber: string,
  code: string,
): Promise<SendOtpResult> {
  const templateId = Number(process.env.SMSIR_VERIFY_TEMPLATE_ID);
  // Must exactly match the variable name used inside the template's
  // #...# placeholder in the sms.ir panel (defaults to "code").
  const paramName = process.env.SMSIR_VERIFY_PARAM_NAME || "code";
  return postVerify(phoneNumber, templateId, [
    { name: paramName, value: code },
  ]);
}

/**
 * Sends any approved sms.ir template (order confirmations etc.).
 * `parameters[].name` must match the #...# variables of that template
 * character for character (case-sensitive).
 */
export async function sendTemplateSms(
  phoneNumber: string,
  templateId: number,
  parameters: VerifyParam[],
): Promise<SendOtpResult> {
  if (!process.env.SMSIR_API_KEY) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[sms.ir] SMSIR_API_KEY is not set — notification SMS not sent.",
      );
      return { success: false };
    }
    console.log(
      `[SMS · DEV MODE] → ${phoneNumber}: template ${templateId}`,
      parameters,
    );
    return { success: true };
  }
  if (!Number.isInteger(templateId) || templateId <= 0) {
    console.error("[sms.ir] invalid template id for notification SMS.");
    return { success: false };
  }
  return postVerify(phoneNumber, templateId, parameters);
}

export async function sendOtpSms(
  phoneNumber: string,
  code: string,
): Promise<SendOtpResult> {
  if (!isConfigured()) {
    // In production, fail CLOSED: reporting success (and printing the
    // code into the server logs) would let anyone with log access sign in
    // as any user.
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[sms.ir] SMSIR_API_KEY / SMSIR_VERIFY_TEMPLATE_ID are not set — cannot send OTP in production.",
      );
      return { success: false };
    }
    // Local development only: print the code instead of sending an SMS.
    console.log(`[SMS · DEV MODE] → ${phoneNumber}: کد ${code}`);
    return { success: true };
  }
  return sendViaSmsIr(phoneNumber, code);
}
