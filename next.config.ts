import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  // HSTS only matters over HTTPS (which is how Vercel serves the site) —
  // harmless locally since browsers ignore it on plain http://localhost.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // 'unsafe-inline' is only for the JSON-LD <script> tags on product
      // pages; tighten this to a nonce-based policy if that script is
      // ever removed. https://zibal.ir is for the Zibal trust-seal script
      // in the footer (it also has to match its integrity hash).
      "script-src 'self' 'unsafe-inline' https://zibal.ir",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The sitemap is built per request (it reads the database); let the
        // CDN keep a copy for an hour so crawlers don't hit the origin.
        source: "/sitemap.xml",
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=3600, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      // ArvanCloud Object Storage — see README → "اتصال Object Storage
      // آروان‌کلاد". Covers both regional endpoints and any custom
      // ARVAN_PUBLIC_URL_BASE domain you configure.
      { protocol: "https", hostname: "**.arvanstorage.ir" },
      { protocol: "https", hostname: "**.arvanstorage.com" },
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
