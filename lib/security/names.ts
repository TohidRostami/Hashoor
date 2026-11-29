/**
 * Validation/normalisation for the first and last name typed at
 * registration. Letters (any script), combining marks, and the Persian
 * half-space (ZWNJ) only — with single spaces / hyphens / apostrophes
 * between words. No digits, URLs, HTML, emoji or control characters, so
 * nothing risky ever lands in the DB, admin tables or invoices.
 */
const INVISIBLE = /[\u200b\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const NAME_RE = /^[\p{L}\p{M}\u200c]+(?:[ '\-][\p{L}\p{M}\u200c]+)*$/u;

export const NAME_MIN = 2;
export const NAME_MAX = 30;

export function cleanNamePart(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const s = value
    .normalize("NFKC")
    // Arabic Yeh/Kaf → Persian Yeh/Kaf, so search & display stay consistent.
    .replace(/\u064a/g, "\u06cc")
    .replace(/\u0643/g, "\u06a9")
    .replace(INVISIBLE, "")
    .replace(/\s+/g, " ")
    .trim();
  // Count letters, not UTF-16 units.
  const length = [...s].length;
  if (length < NAME_MIN || length > NAME_MAX) return null;
  return NAME_RE.test(s) ? s : null;
}

export type CleanName = { first: string; last: string; full: string };

export function validatePersonName(
  first: unknown,
  last: unknown,
): CleanName | null {
  const f = cleanNamePart(first);
  const l = cleanNamePart(last);
  if (!f || !l) return null;
  return { first: f, last: l, full: `${f} ${l}` };
}
