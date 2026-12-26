"use client";

import { useEffect } from "react";
import { useCartStore } from "@/lib/store/cart";

/**
 * Rendered by the payment-result page once the order is confirmed paid.
 * Until then the cart is kept, so a customer who backed out of the bank page
 * can simply try again.
 */
export function ClearCart() {
  useEffect(() => {
    useCartStore.getState().clear();
  }, []);
  return null;
}
