import type { ChartEntry } from '../db/repo';
import { CATEGORY_COLORS } from '../theme';

/** Filter / group key for "nothing set" (no category, no sub-category, no firm, no person). */
export const NONE = 'none';

export type GroupBy = 'category' | 'subcategory' | 'firm' | 'person';

export interface Slice {
  /** Id, or NONE. */
  key: string;
  name: string;
  amount: number;
  color: string;
  icon?: string;
  count: number;
}

const NONE_NAME: Record<GroupBy, string> = {
  category: 'No category',
  subcategory: 'No sub-category',
  firm: 'No firm',
  person: 'No person',
};
const NONE_COLOR = '#B0B7C0';

function keyOf(e: ChartEntry, by: GroupBy): string {
  const id = by === 'category' ? e.categoryId : by === 'subcategory' ? e.subcategoryId : by === 'firm' ? e.firmId : e.personId;
  return id ?? NONE;
}

function nameOf(e: ChartEntry, by: GroupBy): string | null {
  return by === 'category' ? e.categoryName : by === 'subcategory' ? e.subcategoryName : by === 'firm' ? e.firmName : e.personName;
}

/**
 * Totals per category / sub-category / firm / person, biggest first, "No …" last. Slices that come to 0 or less
 * (e.g. fully returned) are left out. Categories keep their own colour; the rest get the palette in order.
 */
export function groupSlices(rows: ChartEntry[], by: GroupBy): Slice[] {
  const map = new Map<string, Slice>();
  for (const e of rows) {
    const key = keyOf(e, by);
    let sl = map.get(key);
    if (!sl) {
      sl = {
        key,
        name: key === NONE ? NONE_NAME[by] : nameOf(e, by) ?? '?',
        amount: 0,
        color: by === 'category' && key !== NONE ? e.categoryColor ?? NONE_COLOR : NONE_COLOR,
        icon: by === 'category' && key !== NONE ? e.categoryIcon ?? 'tag' : undefined,
        count: 0,
      };
      map.set(key, sl);
    }
    sl.amount += e.value;
    if (e.value > 0) sl.count += 1;
  }
  const list = [...map.values()]
    .filter(s => s.amount > 0)
    .sort((a, b) => (a.key === NONE ? 1 : b.key === NONE ? -1 : b.amount - a.amount || a.name.localeCompare(b.name)));
  if (by !== 'category') {
    let i = 0;
    for (const s of list) if (s.key !== NONE) s.color = CATEGORY_COLORS[i++ % CATEGORY_COLORS.length];
  }
  return list;
}

/** Where we are in Charts: each set field narrows the entries (NONE = entries without it). */
export interface ChartPath {
  categoryId?: string;
  subcategoryId?: string;
  firmId?: string;
  personId?: string;
}

const match = (id: string | null, want: string | undefined) => want === undefined || (want === NONE ? id === null : id === want);

export function filterPath(rows: ChartEntry[], p: ChartPath): ChartEntry[] {
  return rows.filter(
    e =>
      match(e.categoryId, p.categoryId) &&
      match(e.subcategoryId, p.subcategoryId) &&
      match(e.firmId, p.firmId) &&
      match(e.personId, p.personId),
  );
}

export const total = (rows: ChartEntry[]) => rows.reduce((n, e) => n + e.value, 0);
