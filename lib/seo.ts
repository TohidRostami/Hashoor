import type { Metadata } from "next";
import { siteConfig } from "@/lib/content";
import { toPersianDigits } from "@/lib/format";
import { DEFAULT_PER_PAGE, PER_PAGE_OPTIONS } from "@/lib/product-constants";

/** Pure helpers for SEO — no database, safe to import anywhere. */

/** Absolute URL on the canonical domain for a path like "/products/x". */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = siteConfig.site.url.replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Serialises structured data for a <script type="application/ld+json">.
 * A plain JSON.stringify is not safe there: a product name or description
 * containing "</script>" would close the tag early. "<" is written as
 * \u003c (still valid JSON), and the two line separators that break
 * older parsers are escaped too.
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Turns free text into a meta description: whitespace collapsed, cut at a
 * word boundary (never in the middle of a word) with an ellipsis.
 */
export function toMetaDescription(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s،,.؛:\-–—]+$/, "")}…`;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function digitsOnly(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/\D/g, "");
}

/**
 * contact.phone / contact.address in site-config.json still hold the
 * template's placeholder text ("021-00000000", "خیابان نمونه"). Search
 * engines must never be told those are the shop's real details, so the
 * structured data only uses them once someone has replaced them.
 */
export function realPhone(value: string | undefined): string | null {
  if (!value) return null;
  const digits = digitsOnly(value);
  if (digits.length < 8 || /0{6,}/.test(digits)) return null;
  return value;
}

export function realAddress(value: string | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v || v.includes("نمونه")) return null;
  return v;
}

/** schema.org BreadcrumbList from [name, path] pairs. */
export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

type ListingParams = {
  sort?: string;
  q?: string;
  page?: string;
  perPage?: string;
};

/** The page number a listing URL asks for (1 for anything unusable). */
export function listingPage(params: ListingParams): number {
  const n = Math.floor(Number(params.page));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

/** perPage from the URL, limited to the values the page offers. */
export function listingPerPage(params: ListingParams): number {
  const n = Number(params.perPage);
  return (PER_PAGE_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_PER_PAGE;
}

/**
 * Index/canonical rules for the product listing pages (/products and each
 * category):
 *  - internal search results, non-default sorting and non-default page
 *    sizes show the same products as the plain list → noindex, no canonical;
 *  - everything else is indexable and canonical to itself, with "?page=N"
 *    only for page 2 and beyond.
 */
export function listingMetadata(
  basePath: string,
  params: ListingParams,
): Pick<Metadata, "alternates" | "robots"> {
  const hasQuery = Boolean(params.q?.trim());
  const sortedDifferently = Boolean(params.sort) && params.sort !== "newest";
  const pageSizeDiffers =
    params.perPage !== undefined && listingPerPage(params) !== DEFAULT_PER_PAGE;

  if (hasQuery || sortedDifferently || pageSizeDiffers) {
    return { alternates: { canonical: null }, robots: { index: false, follow: true } };
  }
  return { alternates: { canonical: listingPath(basePath, params) } };
}

/** The listing's own URL path: "?page=N" only from page 2 on. */
export function listingPath(basePath: string, params: ListingParams): string {
  const page = listingPage(params);
  return page > 1 ? `${basePath}?page=${page}` : basePath;
}

/** " - صفحه ۲" for page 2 and beyond, so paginated titles stay unique. */
export function pageTitleSuffix(page: number): string {
  return page > 1 ? ` - صفحه ${toPersianDigits(page)}` : "";
}

/**
 * Share image used whenever a page has none of its own (1200×630, the size
 * Facebook / Telegram / WhatsApp / X all crop to). It's referenced explicitly
 * rather than through an `opengraph-image` file: a page that sets its own
 * `openGraph` replaces the layout's object completely — the file-convention
 * image included — so the pages would otherwise be left with no og:image.
 */
export const DEFAULT_SHARE_IMAGE = {
  url: "/og-default.png",
  width: 1200,
  height: 630,
  alt: siteConfig.site.name,
};

type ShareInput = {
  /** Page path (made absolute through metadataBase). */
  path: string;
  title: string;
  description: string;
  /** The page's own image; the default brand card when omitted. */
  image?: { url: string; alt?: string };
};

/** A complete `openGraph` object — see DEFAULT_SHARE_IMAGE for why every page spells it out. */
export function openGraphFor({
  path,
  title,
  description,
  image,
}: ShareInput): NonNullable<Metadata["openGraph"]> {
  return {
    type: "website",
    locale: "fa_IR",
    siteName: siteConfig.site.name,
    url: path,
    title,
    description,
    images: [image ? { url: image.url, alt: image.alt ?? title } : DEFAULT_SHARE_IMAGE],
  };
}

/** A complete `twitter` object, matching openGraphFor. */
export function twitterFor({
  title,
  description,
  image,
}: Omit<ShareInput, "path">): NonNullable<Metadata["twitter"]> {
  return {
    card: "summary_large_image",
    title,
    description,
    images: [image?.url ?? DEFAULT_SHARE_IMAGE.url],
  };
}

/**
 * Complete metadata for a plain content page (about, FAQ, returns…): title,
 * description, its own canonical, and Open Graph / Twitter tags that carry
 * the page's title instead of inheriting the home page's.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const shareTitle = `${title} | ${siteConfig.site.name}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: openGraphFor({ path, title: shareTitle, description }),
    twitter: twitterFor({ title: shareTitle, description }),
  };
}
