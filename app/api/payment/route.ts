import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { siteOrigin, verifyPayment } from "@/lib/payment";
import { markOrderPaid } from "@/lib/order-notifications";
import { failPendingOrder } from "@/lib/orders/lifecycle";

/**
 * Where Zibal sends the customer back after paying (or giving up). This exact
 * address is what initiatePayment() sends with every payment request, so
 * nothing has to be typed into the Zibal panel except the website's domain
 * (haashor.com), which Zibal checks the callback against:
 *
 *   {BETTER_AUTH_URL}/api/payment
 *
 * Zibal appends  ?success=1|0&status=…&trackId=…&orderId=…  The order is found
 * by trackId (saved on the order as gatewayRef when the payment was opened).
 *
 * NOTHING in that query string decides anything — `success`, `status` and
 * `orderId` can be typed into the address bar by anyone. The server asks Zibal
 * itself (verifyPayment) and compares the amount and order reference it gets
 * back with what is stored on the order.
 *
 * Safe to call repeatedly: markOrderPaid() is idempotent, so a refresh, a
 * double click or the "check again" link on the result page never double-uses
 * a discount or sends a second SMS.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const trackId = params.get("trackId");
  const claimedOrder = params.get("orderId");

  // Redirect to the PUBLIC address, not request.url: behind the CDN / Caddy the
  // latter is the container's own http://localhost:3000.
  const resultUrl = (orderId?: string) => {
    const res = NextResponse.redirect(
      new URL(
        orderId ? `/checkout/result?order=${encodeURIComponent(orderId)}` : "/checkout/result",
        siteOrigin(),
      ),
    );
    // One customer's redirect must never be served to another from the CDN's cache.
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

  // Zibal track ids are plain integers; refuse anything else before touching the database.
  if (!trackId || !/^\d{1,20}$/.test(trackId)) return resultUrl();

  const order = await prisma.order.findFirst({
    where: { gatewayRef: trackId },
    select: { id: true, orderNumber: true, total: true, status: true },
  });
  if (!order) return resultUrl();

  // Zibal echoes back the orderId we sent. If it names a different order, this
  // isn't a callback for this payment.
  if (claimedOrder && claimedOrder !== order.orderNumber) return resultUrl();

  // Already settled (a refresh, or Zibal calling twice): just show the result.
  // A CANCELLED order is still checked — a customer who sat on the bank page past
  // the reservation window may have paid after it was cancelled, and
  // markOrderPaid() honours that payment.
  if (order.status !== "PENDING_PAYMENT" && order.status !== "CANCELLED") {
    return resultUrl(order.id);
  }

  try {
    const verdict = await verifyPayment({
      trackId,
      total: order.total,
      orderNumber: order.orderNumber,
    });

    if (verdict.state === "paid") {
      await markOrderPaid(order.id, verdict.refId);
    } else if (verdict.state === "failed") {
      // Zibal says it did not happen (cancelled / wrong card / no funds): free the reserved stock.
      await failPendingOrder(order.id);
    }
    // "pending": the customer is still at the bank — leave everything as it is.
  } catch (e) {
    // Couldn't reach Zibal, or got an answer that doesn't add up (wrong amount,
    // unregistered server IP, …). Do NOT cancel — the customer may well have
    // paid. The result page shows "being checked" with a link that comes back
    // here, and an unpaid order expires on its own later.
    console.error(
      `[payment] verifying order ${order.orderNumber} failed:`,
      e instanceof Error ? e.message : e,
    );
  }
  return resultUrl(order.id);
}
