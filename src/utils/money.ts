import { CURRENCIES, DIRHAM } from './currencies';

export { DIRHAM };

/**
 * All money is stored as integers in minor units (fils for AED: 1 AED = 100 fils)
 * so we never get floating point rounding errors.
 */

/** Parse user input like "100", "12.5", "1,250.75" into minor units. Returns null if invalid / zero. */
export function parseAmount(input: string): number | null {
  const s = input.replace(/,/g, '').replace(/\s/g, '').trim();
  if (s === '' || s === '.') return null;
  if (!/^\d*\.?\d{0,2}$/.test(s)) return null;
  const value = Math.round(parseFloat(s) * 100);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Minor units -> "1,250.75" (no currency). */
export function formatPlain(minor: number): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (abs % 100).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/**
 * The sign shown for a currency code (Settings > Currency; table in `utils/currencies.ts`): "₹" for INR, the UAE Dirham
 * sign (U+20C3) for AED, the code itself for an unknown one. Amounts are never converted.
 * Phone fonts do not have the Dirham sign yet, so the app draws it itself: on screen with the small `Dirham` font
 * (`components/AppText.tsx`), in PDFs as a shape (`reports/currencyGlyphs.ts`). Text that leaves the app (share text,
 * notifications, pop-ups, Excel) uses `plainCurrency` / `formatMoneyText`, which write "AED" for it.
 */
export function currencySign(currency = 'AED'): string {
  return CURRENCIES[currency]?.[1] ?? currency;
}

/** Minor units -> "₹ 1,250.75" (the sign of the currency). */
export function formatMoney(minor: number, currency = 'AED'): string {
  return `${currencySign(currency)} ${formatPlain(minor)}`;
}

/** For text shown outside the app's own fonts: the Dirham sign becomes "AED". */
export function plainCurrency(s: string): string {
  return s.replace(/\u20C3/g, 'AED');
}

/** Like formatMoney, for text shown outside the app's own fonts ("AED 1,250.75" for the Dirham). */
export function formatMoneyText(minor: number, currency = 'AED'): string {
  return plainCurrency(formatMoney(minor, currency));
}

/** Minor units -> editable input string, e.g. 1250 -> "12.5" */
export function toInputString(minor: number): string {
  const v = minor / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '');
}
