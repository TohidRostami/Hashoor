import type { Metadata } from "next";
import { CartView } from "@/components/shop/cart-view";
import { getSiteSettings } from "@/lib/queries/settings";

export const metadata: Metadata = {
  title: "سبد خرید",
  robots: { index: false },
};

// The free-shipping bar reads the admin settings, so don't freeze them at build time.
export const dynamic = "force-dynamic";

export default async function CartPage() {
  const shipping = await getSiteSettings();
  return <CartView shipping={shipping} />;
}
