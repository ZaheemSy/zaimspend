const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DAY_MS = 24 * 60 * 60 * 1000;

export function nowISO(): string {
  return new Date().toISOString();
}

export function startOfDay(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Week starts on Monday. */
export function startOfWeek(d = new Date()): Date {
  const s = startOfDay(d);
  const diff = (s.getDay() + 6) % 7;
  return new Date(s.getTime() - diff * DAY_MS);
}

export function startOfMonth(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

/** "14:05" */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** "29 Nov" or "29 Nov 2025" if not this year */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}`;
}

/** "29 Nov 2026, 14:05" */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${formatTime(iso)}`;
}

/** "Today", "Yesterday", "Fri, 27 Nov" */
export function formatDayHeader(iso: string): string {
  const d = startOfDay(new Date(iso)).getTime();
  const today = startOfDay().getTime();
  if (d === today) return 'Today';
  if (d === today - DAY_MS) return 'Yesterday';
  const dd = new Date(iso);
  return `${DAYS[dd.getDay()]}, ${formatDate(iso)}`;
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "2026-11-29_150512" for file names */
export function fileStamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(
    d.getMinutes(),
  )}${pad2(d.getSeconds())}`;
}
