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

/** Minor units -> "AED 1,250.75" */
export function formatMoney(minor: number, currency = 'AED'): string {
  return `${currency} ${formatPlain(minor)}`;
}

/** Minor units -> editable input string, e.g. 1250 -> "12.5" */
export function toInputString(minor: number): string {
  const v = minor / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '');
}
