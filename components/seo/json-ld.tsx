import { jsonLdString } from "@/lib/seo";

/** Renders structured data as <script type="application/ld+json"> (escaped safely). */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdString(data) }}
    />
  );
}
