import { siteConfig } from "@/lib/content";

/**
 * Payment gateway seam.
 *
 *  - PAYMENT_GATEWAY_MERCHANT_ID set  → real payments through ZarinPal (v4 API).
 *  - not set                          → the local simulator
 *    (/checkout/payment-simulator/[orderId]), but ONLY outside production or
 *    when PAYMENT_SIMULATOR=true. The simulator lets the customer mark their
 *    own order as paid, so a live shop must never expose it by accident:
 *    with neither a merchant id nor PAYMENT_SIMULATOR=true, checkout in
 *    production refuses politely instead of giving goods away.
 *
 * To use another Iranian gateway (Zibal, IDPay, …) only initiatePayment() and
 * verifyPayment() change; checkout, the callback route and the result page
 * keep working as they are.
 *
 * Optional environment:
 *   PAYMENT_GATEWAY_BASE_URL  default https://payment.zarinpal.com
 *                             (use https://sandbox.zarinpal.com to test)
 *   PAYMENT_SIMULATOR=true    keep the simulator on in production (testing only)
 */

export type PaymentInitResult =
  | {
      ok: true;
      /** Where to send the customer: the bank page, or the local simulator. */
      redirectUrl: string;
      /** The gateway's reference for this payment (ZarinPal's "authority"). */
      gatewayRef?: string;
    }
  | { ok: false; error: string };

export type PaymentVerifyResult = {
  success: boolean;
  /** The bank's tracking number — shown on the receipt and invoice. */
  refId?: string;
  message?: string;
};

const GATEWAY_BASE = (
  process.env.PAYMENT_GATEWAY_BASE_URL ?? "https://payment.zarinpal.com"
).replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 15_000;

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

type GatewayReply = {
  data: Record<string, unknown>;
  error: { code?: number; message?: string } | null;
};

/** One call to the gateway. ZarinPal answers `data: []` / `errors: {…}` on failure, `data: {…}` / `errors: []` on success. */
async function callGateway(
  action: "request" | "verify",
  body: Record<string, unknown>,
): Promise<GatewayReply> {
  const res = await fetch(`${GATEWAY_BASE}/pg/v4/payment/${action}.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as {
    data?: unknown;
    errors?: unknown;
  } | null;
  if (!json)
    throw new Error(`gateway ${action}: unreadable reply (HTTP ${res.status})`);

  const data =
    json.data && !Array.isArray(json.data)
      ? (json.data as Record<string, unknown>)
      : {};
  const error =
    json.errors && !Array.isArray(json.errors)
      ? (json.errors as { code?: number; message?: string })
      : null;
  return { data, error };
}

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
  total: number;
  /** Customer's mobile (09…), shown to them on the bank page. */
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

  try {
    const { data, error } = await callGateway("request", {
      merchant_id: merchant,
      amount: Math.round(order.total) * 10, // toman → rial
      callback_url: `${siteOrigin()}/api/payment/callback`,
      description: `سفارش ${order.orderNumber}`,
      metadata: order.mobile ? { mobile: order.mobile } : undefined,
    });

    const authority = typeof data.authority === "string" ? data.authority : "";
    if (Number(data.code) === 100 && authority) {
      return {
        ok: true,
        redirectUrl: `${GATEWAY_BASE}/pg/StartPay/${authority}`,
        gatewayRef: authority,
      };
    }
    console.error(
      `[payment] gateway refused order ${order.orderNumber}: code=${error?.code ?? data.code} ${error?.message ?? ""}`,
    );
  } catch (e) {
    console.error(
      `[payment] gateway unreachable for order ${order.orderNumber}:`,
      e instanceof Error ? e.message : e,
    );
  }
  return {
    ok: false,
    error: "اتصال به درگاه پرداخت برقرار نشد. لطفاً دوباره تلاش کنید.",
  };
}

/** Gateway answers that mean "this payment did not happen" (as opposed to "we couldn't tell"). */
const DEFINITE_FAILURE_CODES = new Set([-50, -51, -53, -54]);

/**
 * Asks the gateway whether the customer really paid.
 *
 * Returns `{ success: false }` only for a definite "no" (cancelled at the
 * bank, unpaid, wrong amount). If the gateway can't be reached or answers
 * something unexpected this THROWS — the caller must then leave the order
 * pending (so a retry can still confirm it) rather than cancel a payment that
 * may in fact have gone through.
 */
export async function verifyPayment(input: {
  total: number;
  gatewayRef: string;
  /** The `Status` query parameter the bank sent back ("OK" / "NOK"). */
  status?: string;
}): Promise<PaymentVerifyResult> {
  if (input.status && input.status.toUpperCase() !== "OK") {
    return { success: false, message: "پرداخت توسط مشتری لغو شد." };
  }

  const merchant = merchantId();
  if (!merchant) throw new Error("PAYMENT_GATEWAY_MERCHANT_ID is not set");

  const { data, error } = await callGateway("verify", {
    merchant_id: merchant,
    amount: Math.round(input.total) * 10,
    authority: input.gatewayRef,
  });

  const code = Number(data.code);
  // 100 = verified now, 101 = already verified earlier (a repeated callback).
  if (code === 100 || code === 101) {
    return {
      success: true,
      refId: data.ref_id != null ? String(data.ref_id) : undefined,
    };
  }
  if (
    error?.code !== undefined &&
    DEFINITE_FAILURE_CODES.has(Number(error.code))
  ) {
    return { success: false, message: error.message };
  }
  throw new Error(
    `gateway verify: unexpected answer (code=${error?.code ?? data.code} ${error?.message ?? ""})`,
  );
}
