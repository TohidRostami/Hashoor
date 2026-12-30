import type { ReactNode } from "react";
import { SiteHeader } from "@/components/layout/header";
import { SiteFooter } from "@/components/layout/footer";
import { RouteTransitionProvider } from "@/components/shared/route-transition-provider";
import { WhatsAppButton } from "@/components/home/whatsapp-questionbox";

// The header (category menu), the footer and most pages read the database.
// Without this Next prerenders them once, at build time, against the
// throw-away database the Dockerfile builds with — so the live site would
// serve an empty menu, no hero image and no featured products, to visitors
// and to Google alike. Rendering per request keeps it all current.
export const dynamic = "force-dynamic";

export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <RouteTransitionProvider>
          <WhatsAppButton />
          {children}
        </RouteTransitionProvider>
      </main>
      <SiteFooter />
    </div>
  );
}
