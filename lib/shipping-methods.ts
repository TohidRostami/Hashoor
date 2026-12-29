/**
 * How an order is sent. Every carrier is "پس‌کرایه" (shipping collect): the
 * customer pays the carrier when the parcel is handed over, so nothing for
 * shipping is charged online — the amount paid at checkout is the goods only.
 *
 * Which carriers exist is managed by the admin in /admin/settings (table
 * `shipping_method`; see lib/queries/shipping-methods.ts). This file holds
 * only what both the browser and the server need.
 *
 * What an order stores in `Order.shippingMethod` is the carrier's TITLE as it
 * was when the order was placed — a copy, so renaming or deleting a carrier
 * later never changes what an old order shows. Orders from before carriers
 * were editable hold "POST" or "TIPAX" instead; LEGACY_TITLES maps those.
 */

/** A carrier as the checkout shows it. */
export type ShippingMethodOption = {
  id: string;
  title: string;
  description: string | null;
};

/** What a brand-new shop starts with, and what checkout falls back to if the table can't be read. */
export const DEFAULT_SHIPPING_METHODS: readonly {
  title: string;
  description: string;
}[] = [
  { title: "پست", description: "ارسال با شرکت ملی پست جمهوری اسلامی ایران" },
  { title: "تیپاکس", description: "ارسال با شرکت تیپاکس" },
];

/** Codes stored on orders placed before carriers could be edited. */
const LEGACY_TITLES: Record<string, string> = {
  POST: "پست",
  TIPAX: "تیپاکس",
};

/** Shown wherever the shipping line of an amount would be. */
export const SHIPPING_COLLECT_LABEL = "پس‌کرایه";

/** The explanation shown next to the choice. */
export const SHIPPING_COLLECT_NOTE =
  "هزینه‌ی ارسال به‌صورت پس‌کرایه است: آن را هنگام تحویل مرسوله به پیک یا اداره‌ی پست پرداخت می‌کنید. در لحظه‌ی خرید فقط مبلغ کالاها به‌صورت آنلاین پرداخت می‌شود.";

/** "پست" — null for an order made before the method was recorded (or an in-person sale). */
export function shippingMethodTitle(
  stored: string | null | undefined,
): string | null {
  const value = stored?.trim();
  if (!value) return null;
  return LEGACY_TITLES[value] ?? value;
}

/** "پست (پس‌کرایه)" — null when the order has no recorded carrier. */
export function shippingMethodLabel(
  stored: string | null | undefined,
): string | null {
  const title = shippingMethodTitle(stored);
  return title ? `${title} (${SHIPPING_COLLECT_LABEL})` : null;
}
