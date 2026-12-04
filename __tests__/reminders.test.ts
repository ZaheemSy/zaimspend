/**
 * Kanks: lent / borrowed money with payments linked to loans, run against a real in-memory SQLite (node:sqlite).
 */
jest.mock('@op-engineering/op-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  return {
    open: () => {
      const d = new DatabaseSync(':memory:');
      const execute = async (sql: string, params: any[] = []) => ({ rows: d.prepare(sql).all(...params) });
      return {
        execute,
        transaction: async (fn: (tx: any) => Promise<void>) => {
          d.exec('BEGIN');
          try {
            await fn({ execute });
            d.exec('COMMIT');
          } catch (e) {
            d.exec('ROLLBACK');
            throw e;
          }
        },
      };
    },
  };
});


import { initDb } from '../src/db/database';
import * as rem from '../src/db/reminders';
import * as repo from '../src/db/repo';

const AED = (n: number) => n * 100;

beforeAll(() => initDb());

const base = (over: Partial<rem.Reminder>): rem.Reminder => ({
  id: 'r1',
  title: 'Rent',
  kind: 'rent',
  amount: AED(5000),
  note: null,
  startDay: '2026-12-10',
  dueDay: '2026-12-10',
  alarmTime: '09:00',
  daysBefore: 0,
  remindMode: 'before',
  repeat: 'none',
  enabled: true,
  doneAt: null,
  paidCount: 0,
  lastPaidAt: null,
  createdAt: '',
  updatedAt: '',
  payKind: null,
  payTarget: null,
  payCategory: null,
  ...over,
});

test('alarm days: on the day, N days before, before + day, every day till the day', () => {
  expect(rem.alarmDays('2026-12-10', 0, 'daily')).toEqual(['2026-12-10']);
  expect(rem.alarmDays('2026-12-10', 3, 'before')).toEqual(['2026-12-07']);
  expect(rem.alarmDays('2026-12-10', 3, 'both')).toEqual(['2026-12-07', '2026-12-10']);
  expect(rem.alarmDays('2026-12-02', 3, 'daily')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
});

test('monthly on the 31st falls on the last day of short months, and keeps the 31st after', () => {
  expect([0, 1, 2, 3].map(k => rem.occurrence('2027-01-31', 'monthly', k))).toEqual([
    '2027-01-31',
    '2027-02-28',
    '2027-03-31',
    '2027-04-30',
  ]);
  expect(rem.nextDueAfter('2027-01-31', 'monthly', '2027-02-28')).toBe('2027-03-31');
  expect(rem.occurrence('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
  expect(rem.nextDueAfter('2026-12-10', 'weekly', '2026-12-10')).toBe('2026-12-17');
  expect(rem.nextDueAfter('2026-12-10', 'none', '2026-12-10')).toBeNull();
});

test('alarms: only times still to come, at the alarm time, with the due text', () => {
  const now = new Date(2026, 11, 8, 10, 0); // 8 Dec, 10:00
  const list = rem.buildAlarms([base({ daysBefore: 3, remindMode: 'daily' })], now, 'AED');
  // 7 Dec and 8 Dec 09:00 have passed.
  expect(list.map(a => new Date(a.at).getDate())).toEqual([9, 10]);
  expect(new Date(list[0].at).getHours()).toBe(9);
  expect(list[0].body).toBe('Rent · AED 5,000.00 · Due tomorrow');
  expect(list[1].body).toBe('Rent · AED 5,000.00 · Due today');
  // Off, or done: no alarms.
  expect(rem.buildAlarms([base({ enabled: false })], now, 'AED')).toEqual([]);
  expect(rem.buildAlarms([base({ doneAt: '2026-12-01T00:00:00Z' })], now, 'AED')).toEqual([]);
});

test('repeating alarms go on into the next due days; overlapping days ring once', () => {
  const now = new Date(2026, 11, 1, 8, 0);
  const weekly = rem.buildAlarms([base({ repeat: 'weekly', daysBefore: 10, remindMode: 'daily' })], now, 'AED');
  const days = weekly.map(a => rem.dayStr(new Date(a.at)));
  expect(new Set(days).size).toBe(days.length);
  expect(days.slice(0, 3)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  expect(weekly.length).toBeLessThanOrEqual(40);
  const monthly = rem.buildAlarms([base({ repeat: 'monthly', daysBefore: 2, remindMode: 'both' })], now, 'AED');
  expect(monthly.slice(0, 4).map(a => rem.dayStr(new Date(a.at)))).toEqual(['2026-12-08', '2026-12-10', '2027-01-08', '2027-01-10']);
});

test('save, mark paid (one-time and monthly), undo, backup', async () => {
  const once = await rem.createReminder({
    title: '  Phone bill ',
    kind: 'bill',
    amount: AED(120),
    dueDay: '2026-12-15',
    alarmTime: '18:30',
    daysBefore: 2,
    remindMode: 'both',
    repeat: 'none',
  });
  const r = (await rem.getReminder(once))!;
  expect(r.title).toBe('Phone bill');
  expect(r.startDay).toBe('2026-12-15');

  expect(await rem.markReminderPaid(once)).toBeNull();
  expect((await rem.getReminder(once))!.doneAt).not.toBeNull();
  await rem.reopenReminder(once);
  expect((await rem.getReminder(once))!.doneAt).toBeNull();

  const loan = await rem.createReminder({
    title: 'Car loan',
    kind: 'loan',
    amount: AED(1500),
    dueDay: '2027-01-31',
    alarmTime: '09:00',
    daysBefore: 0,
    remindMode: 'daily',
    repeat: 'monthly',
  });
  expect(await rem.markReminderPaid(loan)).toBe('2027-02-28');
  expect(await rem.markReminderPaid(loan)).toBe('2027-03-31');
  // Undo the second "Paid": back to February.
  const before = { dueDay: '2027-02-28', doneAt: null, paidCount: 1, lastPaidAt: null };
  await rem.restorePaidState(loan, before);
  expect((await rem.getReminder(loan))!.dueDay).toBe('2027-02-28');
  expect(await rem.markReminderPaid(loan)).toBe('2027-03-31');
  const l = (await rem.getReminder(loan))!;
  expect(l.paidCount).toBe(2);
  expect(l.doneAt).toBeNull();
  expect(l.remindMode).toBe('before'); // 0 days before: mode does not matter

  await expect(rem.createReminder({ ...l, title: ' ', dueDay: '2027-01-01' })).rejects.toThrow('Enter a name');

  // Changing the due day starts the series again from it.
  await rem.updateReminder(loan, { ...l, dueDay: '2027-05-05' });
  expect((await rem.getReminder(loan))!.startDay).toBe('2027-05-05');

  const snap = await repo.exportAll();
  expect(snap.reminders?.length).toBe(2);
  await repo.replaceAll(snap);
  expect((await rem.listReminders()).map(x => x.title).sort()).toEqual(['Car loan', 'Phone bill']);
});

test('Paid records the money where asked; Undo removes it; a failed record changes nothing', async () => {
  const kanks = require('../src/db/kanks');
  const book = await repo.createBook('Rem book');
  const bankBefore = (await repo.getBank()).balance;
  const mk = (title: string, repeat: rem.ReminderRepeat = 'monthly') =>
    rem.createReminder({ title, kind: 'bill', amount: AED(300), dueDay: '2027-03-10', alarmTime: '09:00', daysBefore: 0, remindMode: 'before', repeat });

  // Book cash out, remembered for next time.
  const bill = await mk('Water');
  const r1 = await rem.payReminder(bill, { kind: 'book', targetId: book, categoryId: 'cat_bills', amount: AED(300), at: '2027-03-09T12:00:00.000Z' });
  expect(r1.next).toBe('2027-04-10');
  expect((await repo.getBook(book))!.totalOut).toBe(AED(300));
  expect((await repo.getBank()).balance).toBe(bankBefore - AED(300));
  const saved = (await rem.getReminder(bill))!;
  expect([saved.payKind, saved.payTarget, saved.payCategory]).toEqual(['book', book, 'cat_bills']);

  // Undo: entry gone, reminder back.
  await rem.undoPayReminder(bill, r1.state, r1.record);
  expect((await repo.getBook(book))!.totalOut).toBe(0);
  expect((await rem.getReminder(bill))!.dueDay).toBe('2027-03-10');

  // A wallet with nothing in it: refused, reminder not marked paid.
  const w = await repo.createPrivatePetty('Empty wallet');
  await expect(rem.payReminder(bill, { kind: 'petty', targetId: w, amount: AED(300), at: '2027-03-09T12:00:00.000Z' })).rejects.toThrow();
  expect((await rem.getReminder(bill))!.dueDay).toBe('2027-03-10');

  // Bank withdrawal.
  const r2 = await rem.payReminder(bill, { kind: 'bank', amount: AED(250), at: '2027-03-09T12:00:00.000Z' });
  expect((await repo.getBank()).balance).toBe(bankBefore - AED(250));
  await rem.undoPayReminder(bill, r2.state, r2.record);
  expect((await repo.getBank()).balance).toBe(bankBefore);

  // Kanks: paying back a new person.
  const loan = await mk('Loan from Ali', 'none');
  const r3 = await rem.payReminder(loan, { kind: 'kank', personName: 'Ali Rem', amount: AED(100), at: '2027-03-09T12:00:00.000Z' });
  expect(r3.next).toBeNull();
  expect((await rem.getReminder(loan))!.doneAt).not.toBeNull();
  const p = (await kanks.listKankPeople()).find((x: any) => x.name === 'Ali Rem');
  expect(p).toBeTruthy();
  expect((await rem.getReminder(loan))!.payTarget).toBe(p.id);
  await rem.undoPayReminder(loan, r3.state, r3.record);
  expect((await rem.getReminder(loan))!.doneAt).toBeNull();

  // Don't record: only marked paid.
  const r4 = await rem.payReminder(loan, { kind: 'none', amount: 0, at: '2027-03-09T12:00:00.000Z' });
  expect(r4.record).toBeNull();
  expect((await repo.getBank()).balance).toBe(bankBefore);
});
