import { query, run } from './database';
import { addBankTxn, addEntry, deleteBankTxn, deleteEntry } from './repo';
import { addKankTxn, deleteKankTxn } from './kanks';
import { uuid } from '../utils/id';
import { nowISO, pad2 } from '../utils/date';
import { formatMoney } from '../utils/money';

// ---------- Reminders: payments to remember (loan, bill, rent…) with an alarm ----------
//
// Table `reminders` (database.ts, v10). Days are local 'YYYY-MM-DD' strings, the alarm time is 'HH:MM'.
// `start_day` is the first due day of a repeating reminder (monthly ones keep its day of the month),
// `due_day` the one that is open now. "Paid" moves a repeating reminder to its next due day; a one-time
// reminder gets `done_at`. Reminders never change any balance and are not in the Logs.
// The phone's alarms are made from this table by reminders/alarms.ts (`syncReminderAlarms`).

export type ReminderKind = 'loan' | 'bill' | 'rent' | 'card' | 'other';
/**
 * With `days_before` N > 0:
 *  'before' = only N days before,
 *  'both'   = N days before and on the due day,
 *  'daily'  = every day from N days before up to the due day.
 * With N = 0 it is just the due day.
 */
export type RemindMode = 'before' | 'both' | 'daily';
export type ReminderRepeat = 'none' | 'weekly' | 'monthly' | 'yearly';

export interface Reminder {
  id: string;
  title: string;
  kind: ReminderKind;
  amount: number | null;
  note: string | null;
  startDay: string;
  dueDay: string;
  alarmTime: string;
  daysBefore: number;
  remindMode: RemindMode;
  repeat: ReminderRepeat;
  enabled: boolean;
  doneAt: string | null;
  paidCount: number;
  lastPaidAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Where the payment was recorded last time (picked again next time). */
  payKind: PayKind | null;
  /** Book id, wallet id or Kanks person id. */
  payTarget: string | null;
  payCategory: string | null;
}

/** Where "Paid" records the money: a book cash out, a wallet spend, a bank withdrawal, a Kanks payment, or nowhere. */
export type PayKind = 'book' | 'petty' | 'bank' | 'kank' | 'none';

export interface ReminderInput {
  title: string;
  kind: ReminderKind;
  amount?: number | null;
  note?: string | null;
  dueDay: string;
  alarmTime: string;
  daysBefore: number;
  remindMode: RemindMode;
  repeat: ReminderRepeat;
  enabled?: boolean;
}

export const KIND_LABEL: Record<ReminderKind, string> = {
  loan: 'Loan',
  bill: 'Bill',
  rent: 'Rent',
  card: 'Card',
  other: 'Other',
};
export const KIND_ICON: Record<ReminderKind, string> = {
  loan: 'hand-coins',
  bill: 'receipt',
  rent: 'house',
  card: 'credit-card',
  other: 'bell',
};
export const REPEAT_LABEL: Record<ReminderRepeat, string> = {
  none: 'Once',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
};
export const MAX_DAYS_BEFORE = 60;

// ---------- Days ----------

export function dayStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local midnight of a 'YYYY-MM-DD' day. */
export function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  return dayStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

/** Whole days from a to b (b later = positive). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

/** The k-th due day of a series that starts on `start` (k = 0 is the start). Monthly on the 31st → last day of shorter months. */
export function occurrence(start: string, repeat: ReminderRepeat, k: number): string {
  const d = parseDay(start);
  if (repeat === 'weekly') return addDays(start, 7 * k);
  if (repeat === 'monthly' || repeat === 'yearly') {
    const months = repeat === 'monthly' ? k : 12 * k;
    const first = new Date(d.getFullYear(), d.getMonth() + months, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return dayStr(new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last)));
  }
  return start;
}

/** The first due day of the series that comes after `day`. Null for a one-time reminder. */
export function nextDueAfter(start: string, repeat: ReminderRepeat, day: string): string | null {
  if (repeat === 'none') return null;
  for (let k = 0; k < 5000; k++) {
    const o = occurrence(start, repeat, k);
    if (o > day) return o;
  }
  return null;
}

/** The days an alarm rings for one due day, earliest first. */
export function alarmDays(due: string, daysBefore: number, mode: RemindMode): string[] {
  const n = Math.max(0, Math.min(MAX_DAYS_BEFORE, Math.floor(daysBefore)));
  if (n === 0) return [due];
  if (mode === 'before') return [addDays(due, -n)];
  if (mode === 'both') return [addDays(due, -n), due];
  return Array.from({ length: n + 1 }, (_, i) => addDays(due, i - n));
}

/** "9:00 AM" from 'HH:MM'. */
export function formatAlarmTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2 Dec, 5:10 PM" for an alarm time (epoch ms). */
export function formatAlarmAt(ms: number): string {
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]}, ${formatAlarmTime(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`)}`;
}

/** "On the day", "3 days before", "3 days before + on the day", "Daily from 3 days before". */
export function remindText(daysBefore: number, mode: RemindMode): string {
  if (daysBefore <= 0) return 'On the day';
  const n = `${daysBefore} day${daysBefore === 1 ? '' : 's'} before`;
  if (mode === 'both') return `${n} + on the day`;
  if (mode === 'daily') return `Daily from ${n}`;
  return n;
}

/** "Today", "Tomorrow", "In 3 days", "1 day late". */
export function dueText(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  if (n > 1) return `Due in ${n} days`;
  return `${-n} day${n === -1 ? '' : 's'} late`;
}

// ---------- Alarms ----------

export interface ReminderAlarm {
  /** Epoch ms. */
  at: number;
  /** Notification id (stable for the same reminder and day). */
  nid: number;
  reminderId: string;
  dueDay: string;
  title: string;
  body: string;
}

function hash32(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 2000000000;
}

/** Android lets an app hold about 500 alarms; we keep well under that. */
export const MAX_ALARMS = 200;
const PER_REMINDER = 40;
const HORIZON_DAYS = 400;

/** The alarms to set on the phone, soonest first: open, switched-on reminders, alarm times still to come. */
export function buildAlarms(list: Reminder[], now: Date, currency: string): ReminderAlarm[] {
  const out: ReminderAlarm[] = [];
  const horizon = dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + HORIZON_DAYS));
  for (const r of list) {
    if (!r.enabled || r.doneAt) continue;
    const [hh, mm] = r.alarmTime.split(':').map(Number);
    // Day → the due day it reminds of (the nearest one when repeats overlap).
    const days = new Map<string, string>();
    let due: string | null = r.dueDay;
    for (let i = 0; due && due <= horizon && days.size < PER_REMINDER && i < 60; i++) {
      for (const d of alarmDays(due, r.daysBefore, r.remindMode)) if (!days.has(d)) days.set(d, due);
      due = nextDueAfter(r.startDay, r.repeat, due);
    }
    const mine: ReminderAlarm[] = [];
    for (const [day, dueDay] of days) {
      const p = parseDay(day);
      const at = new Date(p.getFullYear(), p.getMonth(), p.getDate(), hh, mm).getTime();
      if (at <= now.getTime()) continue;
      const amount = r.amount ? `${formatMoney(r.amount, currency)} · ` : '';
      mine.push({
        at,
        nid: hash32(`${r.id}|${day}`),
        reminderId: r.id,
        dueDay,
        title: r.title,
        body: `${KIND_LABEL[r.kind]} · ${amount}${dueText(dueDay, day)}`,
      });
    }
    mine.sort((a, b) => a.at - b.at);
    out.push(...mine.slice(0, PER_REMINDER));
  }
  out.sort((a, b) => a.at - b.at);
  return out.slice(0, MAX_ALARMS);
}

/** The next time a reminder rings, or null. */
export function nextAlarm(r: Reminder, now: Date): number | null {
  return buildAlarms([r], now, 'AED')[0]?.at ?? null;
}

// ---------- Read / write ----------

const toReminder = (r: any): Reminder => ({
  id: r.id,
  title: r.title,
  kind: (r.kind in KIND_LABEL ? r.kind : 'other') as ReminderKind,
  amount: r.amount == null ? null : Number(r.amount),
  note: r.note ?? null,
  startDay: r.start_day,
  dueDay: r.due_day,
  alarmTime: r.alarm_time,
  daysBefore: Number(r.days_before ?? 0),
  remindMode: (['before', 'both', 'daily'].includes(r.remind_mode) ? r.remind_mode : 'before') as RemindMode,
  repeat: (r.repeat in REPEAT_LABEL ? r.repeat : 'none') as ReminderRepeat,
  enabled: Number(r.enabled) === 1,
  doneAt: r.done_at ?? null,
  paidCount: Number(r.paid_count ?? 0),
  lastPaidAt: r.last_paid_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  payKind: (['book', 'petty', 'bank', 'kank', 'none'].includes(r.pay_kind) ? r.pay_kind : null) as PayKind | null,
  payTarget: r.pay_target ?? null,
  payCategory: r.pay_category ?? null,
});

/** Open ones first (soonest due first), then done ones (latest done first). */
export async function listReminders(): Promise<Reminder[]> {
  const rows = await query(
    `SELECT * FROM reminders ORDER BY (done_at IS NOT NULL), CASE WHEN done_at IS NULL THEN due_day END, done_at DESC, title`,
  );
  return rows.map(toReminder);
}

export async function getReminder(id: string): Promise<Reminder | null> {
  const rows = await query('SELECT * FROM reminders WHERE id = ?', [id]);
  return rows[0] ? toReminder(rows[0]) : null;
}

function clean(input: ReminderInput) {
  const title = input.title.trim();
  if (!title) throw new Error('Enter a name');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDay)) throw new Error('Pick the due day');
  if (!/^\d{2}:\d{2}$/.test(input.alarmTime)) throw new Error('Pick the alarm time');
  if (input.amount != null && (!Number.isInteger(input.amount) || input.amount < 0)) throw new Error('Amount is not valid');
  const daysBefore = Math.max(0, Math.min(MAX_DAYS_BEFORE, Math.floor(input.daysBefore || 0)));
  return {
    title,
    kind: input.kind in KIND_LABEL ? input.kind : 'other',
    amount: input.amount || null,
    note: input.note?.trim() || null,
    dueDay: input.dueDay,
    alarmTime: input.alarmTime,
    daysBefore,
    remindMode: daysBefore === 0 ? 'before' : input.remindMode,
    repeat: input.repeat in REPEAT_LABEL ? input.repeat : 'none',
    enabled: input.enabled === false ? 0 : 1,
  };
}

export async function createReminder(input: ReminderInput): Promise<string> {
  const c = clean(input);
  const id = uuid();
  const now = nowISO();
  await run(
    `INSERT INTO reminders (id, title, kind, amount, note, start_day, due_day, alarm_time, days_before, remind_mode, repeat,
       enabled, done_at, paid_count, last_paid_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?)`,
    [id, c.title, c.kind, c.amount, c.note, c.dueDay, c.dueDay, c.alarmTime, c.daysBefore, c.remindMode, c.repeat, c.enabled, now, now],
  );
  return id;
}

/** A new due day starts the series again from that day (and opens a done reminder again). */
export async function updateReminder(id: string, input: ReminderInput): Promise<void> {
  const old = await getReminder(id);
  if (!old) throw new Error('Reminder not found');
  const c = clean(input);
  const moved = c.dueDay !== old.dueDay;
  await run(
    `UPDATE reminders SET title = ?, kind = ?, amount = ?, note = ?, start_day = ?, due_day = ?, alarm_time = ?, days_before = ?,
       remind_mode = ?, repeat = ?, enabled = ?, done_at = ?, updated_at = ? WHERE id = ?`,
    [
      c.title,
      c.kind,
      c.amount,
      c.note,
      moved || c.repeat !== old.repeat ? c.dueDay : old.startDay,
      c.dueDay,
      c.alarmTime,
      c.daysBefore,
      c.remindMode,
      c.repeat,
      c.enabled,
      moved ? null : old.doneAt,
      nowISO(),
      id,
    ],
  );
}

export async function deleteReminder(id: string): Promise<void> {
  await run('DELETE FROM reminders WHERE id = ?', [id]);
}

export async function setReminderEnabled(id: string, enabled: boolean): Promise<void> {
  await run('UPDATE reminders SET enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, nowISO(), id]);
}

/** Paid: a repeating reminder moves to its next due day, a one-time one is done. Returns the next due day (or null). */
export async function markReminderPaid(id: string): Promise<string | null> {
  const r = await getReminder(id);
  if (!r) throw new Error('Reminder not found');
  if (r.doneAt) return null;
  const now = nowISO();
  const next = nextDueAfter(r.startDay, r.repeat, r.dueDay);
  if (next) {
    await run('UPDATE reminders SET due_day = ?, paid_count = paid_count + 1, last_paid_at = ?, updated_at = ? WHERE id = ?', [
      next,
      now,
      now,
      id,
    ]);
  } else {
    await run('UPDATE reminders SET done_at = ?, paid_count = paid_count + 1, last_paid_at = ?, updated_at = ? WHERE id = ?', [
      now,
      now,
      now,
      id,
    ]);
  }
  return next;
}

/** Undo "Paid" on a one-time reminder. */
export async function reopenReminder(id: string): Promise<void> {
  await run(
    'UPDATE reminders SET done_at = NULL, paid_count = MAX(paid_count - 1, 0), updated_at = ? WHERE id = ? AND done_at IS NOT NULL',
    [nowISO(), id],
  );
}

export interface PaidState {
  dueDay: string;
  doneAt: string | null;
  paidCount: number;
  lastPaidAt: string | null;
}

/** Undo "Paid" (one-time or repeating): puts back what the reminder was before. */
export async function restorePaidState(id: string, p: PaidState): Promise<void> {
  await run('UPDATE reminders SET due_day = ?, done_at = ?, paid_count = ?, last_paid_at = ?, updated_at = ? WHERE id = ?', [
    p.dueDay,
    p.doneAt,
    p.paidCount,
    p.lastPaidAt,
    nowISO(),
    id,
  ]);
}

// ---------- Paid, with the money recorded ----------

/** The cash-out category first offered for a type (when nothing was picked before). */
export const KIND_CATEGORY: Record<ReminderKind, string> = {
  loan: 'cat_other',
  bill: 'cat_bills',
  rent: 'cat_rent',
  card: 'cat_bills',
  other: 'cat_other',
};

export interface PayInput {
  kind: PayKind;
  /** Book id, wallet id or Kanks person id. */
  targetId?: string | null;
  /** Kanks: a new person's name when no person is picked. */
  personName?: string;
  categoryId?: string | null;
  amount: number;
  /** ISO time of the payment. */
  at: string;
  note?: string;
}

/** What "Paid" wrote, so Undo can remove it. */
export type PaidRecord = { kind: 'entry' | 'bank' | 'kank'; id: string } | null;

/**
 * Records the payment (if asked), then marks the reminder paid and remembers where it was recorded.
 * If recording fails (e.g. not enough left in the wallet) nothing is changed.
 */
export async function payReminder(
  id: string,
  p: PayInput,
): Promise<{ next: string | null; state: PaidState; record: PaidRecord }> {
  const r = await getReminder(id);
  if (!r) throw new Error('Reminder not found');
  if (r.doneAt) throw new Error('Already paid');
  if (p.kind !== 'none' && (!Number.isInteger(p.amount) || p.amount <= 0)) throw new Error('Enter the amount paid');
  const state: PaidState = { dueDay: r.dueDay, doneAt: r.doneAt, paidCount: r.paidCount, lastPaidAt: r.lastPaidAt };
  const note = p.note?.trim() || r.title;

  let record: PaidRecord = null;
  let target = p.targetId ?? null;
  if (p.kind === 'book' || p.kind === 'petty') {
    if (!target) throw new Error(p.kind === 'book' ? 'Pick a book' : 'Pick a wallet');
    const entryId = await addEntry({ kind: p.kind, id: target, type: 'out', amount: p.amount, categoryId: p.categoryId ?? null, note, at: p.at });
    record = { kind: 'entry', id: entryId };
  } else if (p.kind === 'bank') {
    record = { kind: 'bank', id: await addBankTxn({ type: 'out', amount: p.amount, note, at: p.at }) };
  } else if (p.kind === 'kank') {
    if (!target && !p.personName?.trim()) throw new Error('Pick who you paid');
    // Paying back money I borrowed.
    const t = await addKankTxn({
      personId: target ?? undefined,
      personName: target ? undefined : p.personName,
      kind: 'payment',
      dir: 'borrowed',
      amount: p.amount,
      at: p.at,
      note,
    });
    target = t.personId;
    record = { kind: 'kank', id: t.id };
  }

  const next = await markReminderPaid(id);
  await run('UPDATE reminders SET pay_kind = ?, pay_target = ?, pay_category = ? WHERE id = ?', [
    p.kind,
    p.kind === 'bank' || p.kind === 'none' ? null : target,
    p.kind === 'book' || p.kind === 'petty' ? p.categoryId ?? null : null,
    id,
  ]);
  return { next, state, record };
}

/** Undo a "Paid": removes what it recorded and puts the reminder back. */
export async function undoPayReminder(id: string, state: PaidState, record: PaidRecord): Promise<void> {
  if (record?.kind === 'entry') await deleteEntry(record.id);
  else if (record?.kind === 'bank') await deleteBankTxn(record.id);
  else if (record?.kind === 'kank') await deleteKankTxn(record.id);
  await restorePaidState(id, state);
}
