"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  getCartItemsStatus,
  type CartItemStatus,
} from "@/app/(shop)/cart/actions";
import { MAX_LINE_QUANTITY } from "@/lib/product-constants";
import { toPersianDigits } from "@/lib/format";
import { useCartStore } from "@/lib/store/cart";

/**
 * The most the customer may order of this line: what is in stock, capped at
 * the per-order limit. 0 when the product is gone or sold out. Before the
 * stock check has answered (`undefined`) only the per-order limit applies.
 */
export function maxQuantity(status: CartItemStatus | undefined): number {
  if (!status) return MAX_LINE_QUANTITY;
  if (!status.available) return 0;
  return Math.max(0, Math.min(status.stock, MAX_LINE_QUANTITY));
}

/**
 * The cart as the customer sees it on the cart and checkout pages: the saved
 * items plus a live check against the database.
 *
 *  - `hydrated`  false on the server and until the browser has loaded the saved
 *                cart (localStorage) — render a skeleton, never "empty cart".
 *  - `items`     the saved cart lines.
 *  - `status`    availability / stock per variantId, or null while the check is
 *                still running.
 *  - `checking`  true while that check is running.
 *
 * As a side effect, a stale cached price is replaced by the current one and a
 * quantity above the remaining stock is lowered, each with a short notice — so
 * the total the customer sees is the total they will be asked to pay.
 * Unavailable or sold-out lines are NOT removed: the cart shows them, flagged,
 * and the customer decides.
 */
export function useCartSync() {
  const hydrated = useSyncExternalStore(
    (onChange) => useCartStore.persist.onFinishHydration(onChange),
    () => useCartStore.persist.hasHydrated(),
    () => false,
  );
  const items = useCartStore((s) => s.items);

  // Re-check only when a different product/variant is in the cart — not on
  // every quantity click.
  const key = items
    .map((i) => `${i.productId}:${i.variantId}`)
    .sort()
    .join("|");

  const [result, setResult] = useState<{
    key: string;
    status: Record<string, CartItemStatus>;
  } | null>(null);

  useEffect(() => {
    if (!hydrated || !key) return;
    let alive = true;

    const lines = useCartStore
      .getState()
      .items.map((i) => ({ productId: i.productId, variantId: i.variantId }));

    getCartItemsStatus(lines)
      .then((statuses) => {
        if (!alive) return;
        const byVariant = Object.fromEntries(
          statuses.map((s) => [s.variantId, s]),
        );

        const {
          items: current,
          updatePrice,
          setQuantity,
        } = useCartStore.getState();
        for (const item of current) {
          const s = byVariant[item.variantId];
          if (!s || !s.available) continue;
          if (s.price !== item.price) {
            updatePrice(item.variantId, s.price);
            toast(`قیمت «${item.name}» به‌روزرسانی شد.`);
          }
          if (s.stock > 0 && item.quantity > s.stock) {
            setQuantity(item.variantId, s.stock);
            toast.error(
              `موجودی «${item.name}» کاهش یافته — تعداد به ${toPersianDigits(s.stock)} تغییر کرد.`,
            );
          }
        }
        setResult({ key, status: byVariant });
      })
      .catch(() => {
        // Offline or a server hiccup: show the cart as it is. The server
        // checks everything again when the order is placed.
        if (alive) setResult({ key, status: {} });
      });

    return () => {
      alive = false;
    };
  }, [hydrated, key]);

  const status = key && result?.key === key ? result.status : null;
  const checking = hydrated && key !== "" && status === null;

  return { hydrated, items, status, checking };
}
