/** Months as 'YYYY-MM' strings, in the phone's local time. */
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const MONTH_SHORT = SHORT;

export function ymOf(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function ymParts(ym: string): { y: number; m: number } {
  const [y, m] = ym.split('-').map(Number);
  return { y, m: m - 1 };
}

export function ymMake(y: number, m: number): string {
  return ymOf(new Date(y, m, 1));
}

/** 'Dec 2026' */
export function ymLabel(ym: string): string {
  const { y, m } = ymParts(ym);
  return `${SHORT[m]} ${y}`;
}

export function ymAdd(ym: string, n: number): string {
  const { y, m } = ymParts(ym);
  return ymOf(new Date(y, m + n, 1));
}

/** ISO range [from, to) covering the whole month. */
export function ymRange(ym: string): { from: string; to: string } {
  const { y, m } = ymParts(ym);
  return { from: new Date(y, m, 1).toISOString(), to: new Date(y, m + 1, 1).toISOString() };
}

/** Every month from `a` to `b` (either order), newest first. */
export function ymList(a: string, b: string, max = 120): string[] {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const out: string[] = [];
  for (let cur = hi; cur >= lo && out.length < max; cur = ymAdd(cur, -1)) out.push(cur);
  return out;
}
