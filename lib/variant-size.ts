/**
 * Where a variant's size lives.
 *
 * Sizes belong to one color of one product: the admin types them on the
 * product form and they are saved on the variant row itself (`sizeName`,
 * `sizeNote`). Rows created before that change still point at the old
 * store-wide Size table (`size`) until `npm run db:migrate-sizes` copies it
 * over — these helpers read the new field first and fall back to the old one,
 * so nothing breaks if the migration has not been run yet.
 */
type LegacySize = { name: string; description?: string | null } | null | undefined;

type VariantWithSize = {
  sizeName: string | null;
  sizeNote?: string | null;
  size?: LegacySize;
};

export function variantSizeName(v: VariantWithSize): string | null {
  return v.sizeName ?? v.size?.name ?? null;
}

function variantSizeNote(v: VariantWithSize): string | null {
  return v.sizeNote ?? v.size?.description ?? null;
}

/** A variant as the pages and forms see it: its own sizeName / sizeNote, no legacy fields. */
export function toVariantDTO<V extends VariantWithSize & { sizeId?: string | null }>(
  v: V,
): Omit<V, "size" | "sizeId"> & { sizeName: string | null; sizeNote: string | null } {
  const rest: Record<string, unknown> = { ...v };
  delete rest.size;
  delete rest.sizeId;
  return {
    ...(rest as Omit<V, "size" | "sizeId">),
    sizeName: variantSizeName(v),
    sizeNote: variantSizeNote(v),
  };
}
