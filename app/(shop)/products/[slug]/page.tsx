import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronLeft } from "lucide-react";

import { ProductCard } from "@/components/shared/product-card";
import { ProductPurchaseSection } from "@/components/shop/product-purchase-section";
import { Reveal } from "@/components/shared/reveal";
import { JsonLd } from "@/components/seo/json-ld";
import { getProductBySlug, getRelatedProducts } from "@/lib/queries/products";
import { siteConfig } from "@/lib/content";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  openGraphFor,
  toMetaDescription,
  twitterFor,
} from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return {};

  const title = product.metaTitle || product.name;
  const description =
    product.metaDescription?.trim() || toMetaDescription(product.description);
  const path = `/products/${product.slug}`;
  const image = product.images[0]
    ? { url: product.images[0].url, alt: product.images[0].alt ?? product.name }
    : undefined;

  // openGraph / twitter replace the site-wide ones rather than merging
  // with them, so everything the pages need is spelled out here.
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: openGraphFor({ path, title, description, image }),
    twitter: twitterFor({ title, description, image }),
  };
}

export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const related = await getRelatedProducts(product.id, product.category.id, 4);
  const inStock =
    product.variants.length === 0 || product.variants.some((v) => v.stock > 0);
  const productUrl = `${siteConfig.site.url}/products/${product.slug}`;

  const returnDays = 7; // same promise as the returns page and the home page

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    name: product.name,
    description: product.description.replace(/\s+/g, " ").trim(),
    url: productUrl,
    ...(product.sku ? { sku: product.sku } : {}),
    category: product.category.title,
    // Google's structured-data guidelines recommend both of these for
    // Product rich results — image also enables the image carousel.
    image: product.images.map((img) => absoluteUrl(img.url)),
    brand: { "@type": "Brand", name: siteConfig.site.name },
    itemCondition: "https://schema.org/NewCondition",
    offers: {
      "@type": "Offer",
      // Every price in this app is stored/displayed in Toman (see
      // lib/format.ts's formatToman), but "IRT" is not a real ISO 4217
      // code — Google's structured-data validator rejects it outright
      // ("Invalid ISO 4217 currency code"). IRR (Rial) is the only
      // code Google accepts for Iranian currency, and 1 Toman = 10
      // Rial, so the price is converted here rather than the currency
      // code changed, keeping both the code and the number valid.
      price: product.price * 10,
      priceCurrency: "IRR",
      availability: inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      url: productUrl,
      seller: { "@type": "Organization", name: siteConfig.site.name },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "IR",
        returnPolicyCategory:
          "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: returnDays,
      },
    },
  };

  // Mirrors the visible breadcrumb nav below — lets Google show the
  // same breadcrumb trail directly in search results.
  const breadcrumb = breadcrumbJsonLd([
    { name: "خانه", path: "/" },
    { name: product.category.title, path: `/products/category/${product.category.slug}` },
    { name: product.name, path: `/products/${product.slug}` },
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <JsonLd data={jsonLd} />
      <JsonLd data={breadcrumb} />

      <nav
        aria-label="مسیر صفحه"
        className="mb-6 flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link href="/" className="transition-colors hover:text-foreground">
          خانه
        </Link>
        <ChevronLeft className="size-3.5 rotate-180" />
        <Link
          href={`/products/category/${product.category.slug}`}
          className="transition-colors hover:text-foreground"
        >
          {product.category.title}
        </Link>
        <ChevronLeft className="size-3.5 rotate-180" />
        <span className="text-foreground/70">{product.name}</span>
      </nav>

      <ProductPurchaseSection product={product} />

      {related.length > 0 && (
        <section className="mt-24">
          <Reveal>
            <h2 className="text-xl font-bold sm:text-2xl">محصولات مرتبط</h2>
          </Reveal>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-4">
            {related.map((p, i) => (
              <Reveal key={p.id} delay={Math.min(i * 0.08, 0.3)}>
                <ProductCard product={p} />
              </Reveal>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
