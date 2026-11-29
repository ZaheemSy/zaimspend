/**
 * A report described independently of the file format.
 * books.ts / kanks.ts build it; pdf.ts draws it. (Excel files are built separately, as plain data sheets.)
 */

export type Align = 'left' | 'right';
export type Tone = 'in' | 'out' | 'muted' | 'warn';

export interface DocColumn {
  title: string;
  /** Relative width. */
  width: number;
  align?: Align;
}

export interface DocCell {
  text: string;
  /** Small grey second line (e.g. the note). */
  sub?: string;
  bold?: boolean;
  tone?: Tone;
}

export interface DocTable {
  heading?: string;
  columns: DocColumn[];
  rows: DocCell[][];
  /** Bold row under the table (subtotal / total). */
  total?: DocCell[];
}

export interface DocStat {
  label: string;
  value: string;
  tone?: Tone;
}

export interface ReportDoc {
  title: string;
  /** Lines under the title: period, filters… */
  info: string[];
  generatedAt: Date;
  /** Summary boxes at the top. */
  stats?: DocStat[];
  /** Tables, in order (summary tables first, then the entries). */
  tables: DocTable[];
  /** Shown when there is nothing to list. */
  emptyText?: string;
}

export const cell = (text: string | number | null | undefined, extra: Omit<DocCell, 'text'> = {}): DocCell => ({
  text: text == null ? '' : String(text),
  ...extra,
});

/** 30/11/2026 */
export function ddmmyyyy(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()}`;
}

/** 1,250.75 (minor units in). */
export function money(minor: number): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** Blank for zero, for in / out columns. */
export const moneyOrBlank = (minor: number) => (minor ? money(minor) : '');

/** "zaimspend-report-30-11-2026.pdf" style names. */
export function fileName(base: string, ext: 'pdf' | 'xlsx', d = new Date()): string {
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  return `${slug || 'report'}-${ddmmyyyy(d).replace(/\//g, '-')}.${ext}`;
}
