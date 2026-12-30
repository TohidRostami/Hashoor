import { permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import {
  ProductsListing,
  type ProductsListingSearchParams,
} from "@/components/shop/products-listing";
import {
  listingMetadata,
  listingPage,
  listingPath,
  openGraphFor,
  pageTitleSuffix,
  twitterFor,
} from "@/lib/seo";

type ProductsPageSearchParams = ProductsListingSearchParams & {
  /** Legacy only — old links/bookmarks used ?category=slug. Redirected
   * below (permanently, so any accumulated search-engine value
   * consolidates onto the new URL) rather than still being handled
   * here, so there's a single canonical URL per category going forward. */
  category?: string;
};

const DESCRIPTION =
  "همه‌ی محصولات فروشگاه هاشور — پوشاک مردانه با طراحی مینیمال و پارچه‌ی باکیفیت. خرید اینترنتی با ارسال به سراسر ایران.";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<ProductsPageSearchParams>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const title = `خرید پوشاک مردانه${pageTitleSuffix(listingPage(sp))}`;
  return {
    title,
    description: DESCRIPTION,
    ...listingMetadata("/products", sp),
    openGraph: openGraphFor({
      path: listingPath("/products", sp),
      title,
      description: DESCRIPTION,
    }),
    twitter: twitterFor({ title, description: DESCRIPTION }),
  };
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<ProductsPageSearchParams>;
}) {
  const params = await searchParams;

  if (params.category) {
    const rest = new URLSearchParams(
      Object.entries(params).filter(
        (entry): entry is [string, string] =>
          entry[0] !== "category" && entry[1] !== undefined,
      ),
    );
    const qs = rest.toString();
    permanentRedirect(
      `/products/category/${params.category}${qs ? `?${qs}` : ""}`,
    );
  }

  return <ProductsListing searchParams={params} />;
}
