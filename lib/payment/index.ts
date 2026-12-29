import { siteConfig } from "@/lib/content";

/**
 * Payment gateway seam — Zibal (https://gateway.zibal.ir, "IPG" API v1).
 *
 *  - PAYMENT_GATEWAY_MERCHANT_ID set  → real payments through Zibal.
 *  - not set                          → the local simulator
 *    (/checkout/payment-simulator/[orderId]), but ONLY outside production or
 *    when PAYMENT_SIMULATOR=true. The simulator lets the customer mark their
 *    own order as paid, so a live shop must never expose it by accident:
 *    with neither a merchant code nor PAYMENT_SIMULATOR=true, checkout in
 *    production refuses politely instead of giving goods away.
 *
 * The flow (https://help.zibal.ir/IPG/API/):
 *   1. initiatePayment()  POST /v1/request  → trackId, then the customer is
 *      sent to  {base}/start/{trackId}.
 *   2. The customer pays; Zibal sends the browser back with
 *      GET {callback}?success=1&status=2&trackId=…&orderId=…
 *   3. verifyPayment()    POST /v1/verify (and /v1/inquiry when it didn't
 *      say "paid") — only THIS server-to-server answer decides whether an
 *      order is paid. Nothing in the callback's query string is trusted.
 *
 * Environment:
 *   PAYMENT_GATEWAY_MERCHANT_ID   the merchant code from the Zibal panel.
 *                                 Never commit it — it lives in the server's .env.
 *   PAYMENT_ALLOW_TEST_MERCHANT   "true" to allow Zibal's public test merchant
 *                                 ("zibal") in production. Test payments are
 *                                 NOT real money, so with it left on an order
 *                                 could be "paid" for free — switch it off (and
 *                                 use the real code) before the shop goes live.
 *   ZIBAL_BASE_URL                optional, default https://gateway.zibal.ir
 *   PAYMENT_SIMULATOR=true        keep the local simulator on in production (testing only)
 */

export type PaymentInitResult =
  | {
      ok: true;
      /** Where to send the customer: the bank page, or the local simulator. */
      redirectUrl: string;
      /** The gateway's reference for this payment (Zibal's `trackId`). */
      gatewayRef?: string;
    }
  | { ok: false; error: string };

export type PaymentVerifyResult =
  /** Zibal confirms the money was paid (and settled to us). */
  | { state: "paid"; refId: string }
  /** Zibal says this payment did NOT happen (cancelled, wrong card, no funds, …). */
  | { state: "failed"; message: string }
  /** The customer hasn't finished at the bank yet — leave the order alone. */
  | { state: "pending" };

const REQUEST_TIMEOUT_MS = 15_000;

/** Zibal's own test merchant: the whole flow works but no money moves. */
const TEST_MERCHANT = "zibal";

const MIN_RIAL = 1_000;
const MAX_RIAL = 4_000_000_000;

function gatewayBase(): string {
  return (
    process.env.ZIBAL_BASE_URL?.trim() || "https://gateway.zibal.ir"
  ).replace(/\/+$/, "");
}

function merchantId(): string | undefined {
  return process.env.PAYMENT_GATEWAY_MERCHANT_ID?.trim() || undefined;
}

/** True when checkout should use the local fake gateway. */
export function isSimulatorEnabled(): boolean {
  if (merchantId()) return false;
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.PAYMENT_SIMULATOR === "true"
  );
}

/**
 * Zibal's public test merchant must not run on a live shop by accident —
 * its payments are free. Allowed outside production, or on purpose with
 * PAYMENT_ALLOW_TEST_MERCHANT=true.
 */
function testMerchantBlocked(merchant: string): boolean {
  return (
    merchant.toLowerCase() === TEST_MERCHANT &&
    process.env.NODE_ENV === "production" &&
    process.env.PAYMENT_ALLOW_TEST_MERCHANT !== "true"
  );
}

/**
 * The public address of the shop (BETTER_AUTH_URL → NEXT_PUBLIC_SITE_URL →
 * site-config). Used for the bank's callback and for redirecting the customer
 * back: behind a CDN / reverse proxy `request.url` shows the internal address
 * (http://localhost:3000), which must never reach a customer's browser.
 */
export function siteOrigin(): string {
  const raw =
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    siteConfig.site.url;
  return raw.replace(/\/+$/, "");
}

/** Prices in the database are toman; Zibal wants rial. */
export function tomanToRial(toman: number): number {
  return Math.round(toman) * 10;
}

// ── talking to Zibal ──────────────────────────────────────────────────────

type ZibalReply = {
  result?: number;
  message?: string;
  trackId?: number;
  /** Payment status — see PAYMENT_STATUS below. */
  status?: number;
  /** rial */
  amount?: number;
  refNumber?: number | string | null;
  orderId?: string | null;
};

/** One POST to the gateway. Throws when it can't be reached or answers garbage. */
async function callZibal(
  path: string,
  body: Record<string, unknown>,
): Promise<ZibalReply> {
  const res = await fetch(`${gatewayBase()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as ZibalReply | null;
  if (!json || typeof json !== "object") {
    throw new Error(`zibal ${path}: unreadable reply (HTTP ${res.status})`);
  }
  return json;
}

/** What Zibal's `result` codes mean for the shop owner — only ever logged, never shown to customers. */
const RESULT_HINTS: Record<number, string> = {
  102: "merchant code not found",
  103: "merchant code is inactive (contract not signed / not approved yet)",
  104: "merchant code is invalid",
  105: "amount is below 1,000 rial",
  106: "callback URL is invalid — its domain must be the website registered for this gateway in the Zibal panel",
  113: "amount is above the allowed maximum",
  115: "this server's IP address is not registered in the Zibal panel",
  117: "callback URL is too long",
  140: "callback URL is missing",
};

const describe = (r: ZibalReply) =>
  `result=${r.result} ${RESULT_HINTS[Number(r.result)] ?? r.message ?? ""}`.trim();

// ── step 1: opening a payment ─────────────────────────────────────────────

/** Zibal only shows saved cards for a well-formed mobile number; anything else is left out. */
const MOBILE_RE = /^09\d{9}$/;

/**
 * Opens a payment for an already-created order.
 *
 * Never throws: a gateway that is down or refuses the request comes back as
 * `{ ok: false, error }`, and checkout then releases the order's stock so the
 * customer can simply try again.
 */
export async function initiatePayment(order: {
  id: string;
  orderNumber: string;
  /** toman */
  total: number;
  /** Customer's mobile (09…), lets Zibal offer their saved cards. */
  mobile?: string;
}): Promise<PaymentInitResult> {
  const merchant = merchantId();

  if (!merchant) {
    if (isSimulatorEnabled()) {
      return {
        ok: true,
        redirectUrl: `/checkout/payment-simulator/${order.id}`,
      };
    }
    return {
      ok: false,
      error:
        "پرداخت آنلاین هنوز فعال نشده است. لطفاً بعداً تلاش کنید یا با ما تماس بگیرید.",
    };
  }

  if (testMerchantBlocked(merchant)) {
    console.error(
      "[payment] the Zibal TEST merchant is configured in production — refusing (payments would be free). Set the real merchant code, or PAYMENT_ALLOW_TEST_MERCHANT=true while testing.",
    );
    return {
      ok: false,
      error: "پرداخت آنلاین موقتاً در دسترس نیست. لطفاً بعداً تلاش کنید.",
    };
  }

  const amount = tomanToRial(order.total);
  if (!Number.isSafeInteger(amount) || amount < MIN_RIAL || amount > MAX_RIAL) {
    console.error(
      `[payment] order ${order.orderNumber}: amount ${amount} rial is outside Zibal's limits`,
    );
    return {
      ok: false,
      error:
        "مبلغ این سفارش برای پرداخت آنلاین مجاز نیست. لطفاً با ما تماس بگیرید.",
    };
  }

  try {
    const reply = await callZibal("/v1/request", {
      merchant,
      amount,
      callbackUrl: `${siteOrigin()}/api/payment`,
      description: `سفارش ${order.orderNumber}`,
      // Unique per order, shows up in Zibal's reports, and comes back in the callback.
      orderId: order.orderNumber,
      ...(order.mobile && MOBILE_RE.test(order.mobile)
        ? { mobile: order.mobile }
        : {}),
    });

    if (
      reply.result === 100 &&
      Number.isSafeInteger(reply.trackId) &&
      Number(reply.trackId) > 0
    ) {
      const trackId = String(reply.trackId);
      return {
        ok: true,
        redirectUrl: `${gatewayBase()}/start/${trackId}`,
        gatewayRef: trackId,
      };
    }
    console.error(
      `[payment] Zibal refused order ${order.orderNumber}: ${describe(reply)}`,
    );
  } catch (e) {
    console.error(
      `[payment] Zibal unreachable for order ${order.orderNumber}:`,
      e instanceof Error ? e.message : e,
    );
  }
  return {
    ok: false,
    error: "اتصال به درگاه پرداخت برقرار نشد. لطفاً دوباره تلاش کنید.",
  };
}

// ── step 3: confirming a payment ──────────────────────────────────────────

/**
 * `status` values that mean "this payment did not and will not happen".
 * (-1 = still waiting for the customer; 1 / 2 = paid; -2 and 21 are Zibal-side
 * problems — "we can't tell", never "failed".)
 */
const FAILED_STATUS: Record<number, string> = {
  3: "پرداخت توسط مشتری لغو شد.",
  4: "شماره کارت نامعتبر است.",
  5: "موجودی کارت کافی نبود.",
  6: "رمز وارد شده اشتباه بود.",
  7: "تعداد دفعات درخواست بیش از حد مجاز بود.",
  8: "سقف تعداد پرداخت روزانه پر شده بود.",
  9: "سقف مبلغ پرداخت روزانه پر شده بود.",
  10: "صادرکنندهٔ کارت نامعتبر است.",
  11: "خطای سوئیچ بانکی.",
  12: "ارتباط با کارت برقرار نشد.",
  15: "تراکنش بازگشت وجه خورده است.",
  16: "تراکنش در حال بازگشت وجه است.",
  18: "تراکنش برگشت خورده است.",
};

/**
 * Settles one gateway answer that says "paid". The amount and the order
 * reference Zibal reports must be exactly what THIS order asked for —
 * otherwise a payment made for something else could be used to take goods.
 */
function confirmedPaid(
  reply: ZibalReply,
  trackId: number,
  expectedRial: number,
  orderNumber: string,
): PaymentVerifyResult {
  if (Number(reply.amount) !== expectedRial) {
    throw new Error(
      `zibal track ${trackId}: AMOUNT MISMATCH — Zibal says ${reply.amount} rial, order ${orderNumber} is ${expectedRial} rial. Not marking it paid; check the Zibal panel by hand.`,
    );
  }
  if (reply.orderId && String(reply.orderId) !== orderNumber) {
    throw new Error(
      `zibal track ${trackId}: ORDER MISMATCH — Zibal says orderId "${reply.orderId}", expected ${orderNumber}. Not marking it paid; check the Zibal panel by hand.`,
    );
  }
  const ref =
    reply.refNumber != null && String(reply.refNumber) !== ""
      ? String(reply.refNumber)
      : String(trackId);
  return { state: "paid", refId: ref };
}

/**
 * Asks Zibal whether the customer really paid for this order.
 *
 * Returns a definite answer — `paid`, `failed` or `pending`. If Zibal can't be
 * reached, or answers something unexpected (bad merchant, unregistered IP,
 * an amount that doesn't match, …) this THROWS: the caller must then leave the
 * order pending, so that a retry can still confirm it, instead of cancelling a
 * payment that may in fact have gone through.
 *
 * The browser's `success` / `status` query parameters are deliberately not an
 * input: anyone can type them into the address bar.
 */
export async function verifyPayment(input: {
  /** Zibal's trackId, as saved on the order (`gatewayRef`). */
  trackId: string;
  /** toman, as stored on the order — never taken from the browser. */
  total: number;
  /** What was sent as `orderId` when the payment was opened. */
  orderNumber: string;
}): Promise<PaymentVerifyResult> {
  const merchant = merchantId();
  if (!merchant) throw new Error("PAYMENT_GATEWAY_MERCHANT_ID is not set");
  if (testMerchantBlocked(merchant))
    throw new Error("the Zibal test merchant is not allowed in production");

  const trackId = Number(input.trackId);
  if (!Number.isSafeInteger(trackId) || trackId <= 0)
    throw new Error(`bad trackId "${input.trackId}"`);
  const expectedRial = tomanToRial(input.total);

  // The call the Zibal docs require after every callback. 100 = money verified now.
  const verify = await callZibal("/v1/verify", { merchant, trackId });
  if (verify.result === 100) {
    return confirmedPaid(verify, trackId, expectedRial, input.orderNumber);
  }

  // 201 = verified before (a repeated callback), 202 = not paid / failed. Anything
  // else is a setup problem (102–104 merchant, 115 IP, 203 unknown trackId …).
  if (verify.result !== 201 && verify.result !== 202) {
    throw new Error(`zibal verify of track ${trackId}: ${describe(verify)}`);
  }

  // Ask what actually happened, so a customer who is still at the bank is never
  // treated like one who gave up.
  const inquiry = await callZibal("/v1/inquiry", { merchant, trackId });
  if (inquiry.result !== 100) {
    throw new Error(`zibal inquiry of track ${trackId}: ${describe(inquiry)}`);
  }
  const status = Number(inquiry.status);

  if (status === 1) {
    // Paid and verified already — by an earlier call of ours (the callback ran twice,
    // or crashed before it could save the order).
    return confirmedPaid(inquiry, trackId, expectedRial, input.orderNumber);
  }
  if (status === -1 || status === 2) {
    // -1: still on the bank page. 2: paid, but our verify hasn't gone through yet —
    // the next try (the result page's "check again" link) will settle it.
    return { state: "pending" };
  }
  if (status in FAILED_STATUS) {
    return { state: "failed", message: FAILED_STATUS[status] };
  }
  throw new Error(
    `zibal inquiry of track ${trackId}: unexpected status ${inquiry.status}`,
  );
}
