/**
 * Strict Iranian-mobile validation. This runs on the SERVER for every
 * auth request — the client-side normalizer in lib/format.ts is a UX
 * nicety only and is never trusted.
 *
 * Only Iranian mobile numbers (+989XXXXXXXXX) are accepted. That is also
 * an anti-abuse measure: SMS-pumping attacks typically target
 * international premium-rate numbers.
 */
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function toLatinDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    if (p >= 0) {
      out += String(p);
      continue;
    }
    const a = ARABIC_DIGITS.indexOf(ch);
    out += a >= 0 ? String(a) : ch;
  }
  return out;
}

/** "0912 123 4567", "+98 912…", "۰۹۱۲…", "00989…" → "+989121234567"; anything else → null. */
export function toIranMobileE164(input: unknown): string | null {
  if (typeof input !== "string" || input.length === 0 || input.length > 32) {
    return null;
  }
  // Allow common separators only; any other character invalidates the input.
  const compact = toLatinDigits(input).replace(/[\s\-().]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;
  const d = compact.replace(/^\+/, "");

  const candidates: string[] = [];
  if (d.startsWith("0098")) candidates.push(d.slice(4));
  if (d.startsWith("98")) candidates.push(d.slice(2));
  if (d.startsWith("0")) candidates.push(d.slice(1));
  candidates.push(d);

  for (const c of candidates) {
    if (/^9\d{9}$/.test(c)) return `+98${c}`;
  }
  return null;
}
