import { cn } from "@/lib/utils";
import {
  GarmentGlyph,
  type GarmentVariant,
} from "@/components/shared/garment-glyph";

const TONES: Record<GarmentVariant, string> = {
  shirts: "bg-[var(--brand-surface)] text-[var(--brand-primary)]",
  tshirts: "bg-[#e8e2d8] text-[var(--brand-primary)]",
  pants: "bg-[#dcd9d1] text-[var(--brand-primary)]",
  outerwear: "bg-[var(--brand-secondary)] text-[var(--brand-background)]",
  shoes: "bg-[#e3ded3] text-[var(--brand-accent)]",
  accessories: "bg-[#e6e0d6] text-[var(--brand-accent-2)]",
};

const KNOWN_VARIANTS = Object.keys(TONES) as GarmentVariant[];

/** The garment drawing for a category slug; unknown slugs get the shirt. */
function variantFor(categorySlug: string | undefined): GarmentVariant {
  return KNOWN_VARIANTS.includes(categorySlug as GarmentVariant)
    ? (categorySlug as GarmentVariant)
    : "shirts";
}

/**
 * Stand-in for a product photo. Pass either the garment `variant` directly, or
 * the product's `categorySlug` (cart and checkout lines only know the slug);
 * with neither, a shirt is drawn.
 */
export function ProductPlaceholder({
  variant,
  categorySlug,
  className,
}: {
  variant?: GarmentVariant;
  categorySlug?: string;
  className?: string;
}) {
  variant ??= variantFor(categorySlug);
  return (
    <div
      className={cn(
        "relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden",
        TONES[variant],
        className,
      )}
    >
      <div
        className="absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, currentColor 0, currentColor 1px, transparent 1px, transparent 7px)",
        }}
      />
      <GarmentGlyph
        variant={variant}
        className="relative h-[46%] w-[46%] opacity-90"
      />
    </div>
  );
}
