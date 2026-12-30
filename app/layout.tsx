import type { Metadata, Viewport } from "next";
import "@fontsource-variable/vazirmatn/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import { Toaster } from "@/components/ui/sonner";
import { siteConfig } from "@/lib/content";
import { openGraphFor, twitterFor } from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.site.url),
  title: {
    default: siteConfig.seo.defaultTitle,
    template: siteConfig.seo.titleTemplate,
  },
  description: siteConfig.seo.defaultDescription,
  applicationName: siteConfig.site.name,
  keywords: siteConfig.site.keywords,
  // Every page is its own canonical ("./" = the page's own path, without
  // the query string). Pages that need something else (the paginated
  // listings, the product pages) set their own.
  alternates: { canonical: "./" },
  openGraph: openGraphFor({
    path: "./",
    title: siteConfig.seo.defaultTitle,
    description: siteConfig.seo.defaultDescription,
  }),
  twitter: twitterFor({
    title: siteConfig.seo.defaultTitle,
    description: siteConfig.seo.defaultDescription,
  }),
  // Search Console / Bing Webmaster ownership tags. Set
  // GOOGLE_SITE_VERIFICATION / BING_SITE_VERIFICATION in .env to the
  // "content" value they give you; nothing is rendered while they are unset.
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION
      ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION }
      : undefined,
  },
};

export const viewport: Viewport = {
  themeColor: siteConfig.theme.colors.background,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        {children}
        <Toaster
          position="top-center"
          dir="rtl"
          toastOptions={{
            classNames: {
              toast: "font-sans",
            },
          }}
        />
      </body>
    </html>
  );
}
