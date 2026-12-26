import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { siteOrigin, verifyPayment } from "@/lib/payment";
import { markOrderPaid } from "@/lib/order-notifications";
import { failPendingOrder } from "@/lib/orders/lifecycle";

/**
 * Where the bank sends the customer back after paying (or giving up). Set this
 * exact address as the callback in the gateway panel (it is also what
 * initiatePayment() sends with each request):
 *
 *   {BETTER_AUTH_URL}/api/payment/callback
 *
 * ZarinPal appends ?Authority=…&Status=OK|NOK. The order is found by that
 * authority (saved on the order as gatewayRef when the payment was opened), and
 * the amount that is verified is the one stored on the order — nothing the
 * browser sends decides what counts as paid.
 *
 * Safe to call repeatedly: markOrderPaid() is idempotent, so a refresh, a
 * double click or the "check again" link on the result page never double-uses
 * a discount or sends a second SMS.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const authority = params.get("Authority") ?? params.get("authority");
  const status = params.get("Status") ?? params.get("status") ?? undefined;

  // Redirect to the PUBLIC address, not request.url: behind the CDN / nginx the
  // latter is the container's own http://localhost:3000.
  const resultUrl = (orderId?: string) =>
    NextResponse.redirect(
      new URL(
        orderId
          ? `/checkout/result?order=${encodeURIComponent(orderId)}`
          : "/checkout/result",
        siteOrigin(),
      ),
    );

  if (!authority || authority.length > 100) return resultUrl();

  const order = await prisma.order.findFirst({
    where: { gatewayRef: authority },
    select: { id: true, total: true, status: true },
  });
  if (!order) return resultUrl();

  // Already settled (a refresh, or the gateway calling twice): just show the result.
  if (order.status !== "PENDING_PAYMENT" && order.status !== "CANCELLED") {
    return resultUrl(order.id);
  }

  try {
    const verdict = await verifyPayment({
      total: order.total,
      gatewayRef: authority,
      status,
    });

    if (verdict.success) {
      await markOrderPaid(order.id, verdict.refId ?? authority);
    } else {
      // The bank says no (cancelled / not paid): free the reserved stock.
      await failPendingOrder(order.id);
    }
  } catch (e) {
    // Couldn't reach the bank or got an unclear answer. Do NOT cancel — the
    // customer may well have paid. The result page shows "being checked" with a
    // link that comes back here, and an unpaid order expires on its own later.
    console.error(
      `[payment] verifying order ${order.id} failed:`,
      e instanceof Error ? e.message : e,
    );
  }
  return resultUrl(order.id);
}
