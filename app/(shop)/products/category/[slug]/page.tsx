import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCategoryBySlug, getCategoryProductCount } from "@/lib/queries/products";
import {
  ProductsListing,
  type ProductsListingSearchParams,
} from "@/components/shop/products-listing";
import { JsonLd } from "@/components/seo/json-ld";
import { siteConfig } from "@/lib/content";
import {
  breadcrumbJsonLd,
  listingMetadata,
  listingPage,
  listingPath,
  openGraphFor,
  pageTitleSuffix,
  toMetaDescription,
  twitterFor,
} from "@/lib/seo";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<ProductsListingSearchParams>;
};

/** "خرید پیراهن مردانه" — what people actually type; every category here is men's wear. */
function shopTitle(title: string): string {
  return `خرید ${title}${title.includes("مردانه") ? "" : " مردانه"}`;
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategoryBySlug(slug);
  if (!category) return {};

  const sp = await searchParams;
  const page = listingPage(sp);
  const path = `/products/category/${category.slug}`;
  const title = `${shopTitle(category.title)}${pageTitleSuffix(page)}`;
  const description = toMetaDescription(
    category.description?.trim()
      ? `${category.description.trim()} — خرید اینترنتی ${category.title} مردانه از فروشگاه ${siteConfig.site.name} با ارسال به سراسر ایران.`
      : `خرید اینترنتی ${category.title} مردانه از فروشگاه ${siteConfig.site.name}؛ طراحی مینیمال، پارچه‌ی باکیفیت و ارسال به سراسر ایران.`,
  );

  return {
    title,
    description,
    ...listingMetadata(path, sp),
    // A category with nothing in it is a thin page: keep it out of the index
    // until products are added (it stays reachable for visitors).
    ...((await getCategoryProductCount(category.slug)) === 0
      ? { alternates: { canonical: null }, robots: { index: false, follow: true } }
      : {}),
    openGraph: openGraphFor({ path: listingPath(path, sp), title, description }),
    twitter: twitterFor({ title, description }),
  };
}

export default async function ProductCategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const category = await getCategoryBySlug(slug);
  if (!category) notFound();

  const sp = await searchParams;
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "خانه", path: "/" },
          { name: "محصولات", path: "/products" },
          { name: category.title, path: `/products/category/${category.slug}` },
        ])}
      />
      <ProductsListing
        categorySlug={category.slug}
        pageTitleOverride={category.title}
        searchParams={sp}
      />
    </>
  );
}
