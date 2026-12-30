import type { Metadata } from "next";
import { Hero } from "@/components/home/hero";
import { ValueProps } from "@/components/home/value-props";
import { CategoriesSection } from "@/components/home/categories-section";
import { FeaturedProducts } from "@/components/home/featured-products";
import { PhilosophySection } from "@/components/home/philosophy-section";
import { NewsletterSection } from "@/components/home/newsletter-section";
import { JsonLd } from "@/components/seo/json-ld";
import { siteConfig } from "@/lib/content";
import {
  absoluteUrl,
  openGraphFor,
  realAddress,
  realPhone,
  twitterFor,
} from "@/lib/seo";

export const metadata: Metadata = {
  // `absolute`: the default title already ends with the brand name, so the
  // "%s | هاشور" template must not be added a second time.
  title: { absolute: siteConfig.seo.defaultTitle },
  description: siteConfig.seo.defaultDescription,
  alternates: { canonical: "/" },
  openGraph: openGraphFor({
    path: "/",
    title: siteConfig.seo.defaultTitle,
    description: siteConfig.seo.defaultDescription,
  }),
  twitter: twitterFor({
    title: siteConfig.seo.defaultTitle,
    description: siteConfig.seo.defaultDescription,
  }),
};

export default function HomePage() {
  const base = siteConfig.site.url;
  const phone = realPhone(siteConfig.contact.phone);
  const address = realAddress(siteConfig.contact.address);
  const sameAs = Object.values(siteConfig.social).filter(Boolean);

  // Only facts that are true go in: the contact fields in
  // content/site-config.json are template placeholders until replaced
  // (see realPhone/realAddress in lib/seo.ts), so they're skipped until then.
  const organization = {
    "@type": "Organization",
    "@id": `${base}/#organization`,
    name: siteConfig.site.name,
    alternateName: siteConfig.site.nameLatin,
    description: siteConfig.site.description,
    url: base,
    logo: absoluteUrl("/logo.png"),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(phone ? { telephone: phone } : {}),
    ...(address
      ? {
          address: {
            "@type": "PostalAddress",
            streetAddress: address,
            addressCountry: "IR",
          },
        }
      : {}),
  };

  const website = {
    "@type": "WebSite",
    "@id": `${base}/#website`,
    url: base,
    name: siteConfig.site.name,
    alternateName: siteConfig.site.nameLatin,
    inLanguage: "fa-IR",
    publisher: { "@id": `${base}/#organization` },
  };

  return (
    <>
      <JsonLd
        data={{ "@context": "https://schema.org", "@graph": [organization, website] }}
      />
      <Hero />
      <ValueProps />
      <CategoriesSection />
      <FeaturedProducts />
      <PhilosophySection />
      <NewsletterSection />
    </>
  );
}
