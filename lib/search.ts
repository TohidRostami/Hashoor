const LATIN_DIGIT: Record<string, string> = {};
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((d, i) => (LATIN_DIGIT[d] = String(i)));
"٠١٢٣٤٥٦٧٨٩".split("").forEach((d, i) => (LATIN_DIGIT[d] = String(i)));

/**
 * Folds Persian text into one comparable form, so a search finds "کیف" whether
 * it was typed with an Arabic keyboard (ك / ي), with or without half-spaces,
 * diacritics or kashida, and with Persian or Latin digits.
 *
 * Use it on BOTH sides of a comparison: normalizeFa(a).includes(normalizeFa(b)).
 */
export function normalizeFa(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةۀ]/g, "ه")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[ً-ٰٟـ]/g, "") // diacritics + kashida
    .replace(/[۰-۹٠-٩]/g, (d) => LATIN_DIGIT[d] ?? d)
    .replace(/[‌‏‎]/g, " ") // ZWNJ & direction marks → space
    .replace(/\s+/g, " ")
    .trim();
}
