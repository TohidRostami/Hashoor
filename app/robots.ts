import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/content";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/account",
          "/checkout",
          "/api/",
          "/cart",
          // Internal search results: endless URL variants with no value of
          // their own (the pages are also noindex).
          "/*?q=",
          "/*&q=",
        ],
      },
    ],
    sitemap: `${siteConfig.site.url}/sitemap.xml`,
  };
}
