import { startOfDay, startOfMonth, startOfWeek } from './date';

/** Period pills (Firms / People list, Charts). */
export type Period = 'all' | 'today' | 'week' | 'month' | 'last' | 'year';

export const PERIODS: { k: Period; label: string }[] = [
  { k: 'all', label: 'All time' },
  { k: 'today', label: 'Today' },
  { k: 'week', label: 'This week' },
  { k: 'month', label: 'This month' },
  { k: 'last', label: 'Last month' },
  { k: 'year', label: 'This year' },
];

export const periodLabel = (p: Period) => PERIODS.find(x => x.k === p)?.label ?? '';

/** ISO [from, to) for a period pill; nothing for "All time". */
export function periodRange(p: Period): { from?: string; to?: string } {
  const now = new Date();
  switch (p) {
    case 'today':
      return { from: startOfDay(now).toISOString() };
    case 'week':
      return { from: startOfWeek(now).toISOString() };
    case 'month':
      return { from: startOfMonth(now).toISOString() };
    case 'last':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString(),
        to: startOfMonth(now).toISOString(),
      };
    case 'year':
      return { from: new Date(now.getFullYear(), 0, 1).toISOString() };
    default:
      return {};
  }
}

