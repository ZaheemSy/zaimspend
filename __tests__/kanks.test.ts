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
import * as kanks from '../src/db/kanks';
import * as repo from '../src/db/repo';

const AED = (n: number) => n * 100;
const day = (d: string) => `2026-${d}T12:00:00.000Z`;

beforeAll(() => initDb());

test('person A borrowed 1000 and gave back 500', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'A', kind: 'loan', dir: 'lent', amount: AED(1000), at: day('11-01') });
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(500), at: day('11-05') });
  const d = (await kanks.getKankPerson(personId))!;
  expect(d.lent.balance).toBe(AED(500));
  expect(d.lent.loans[0].remaining).toBe(AED(500));
  expect(d.borrowed.balance).toBe(0);
  // Same name (any case) is the same person
  const again = await kanks.addKankTxn({ personName: ' a ', kind: 'loan', dir: 'borrowed', amount: AED(50), at: day('11-06') });
  expect(again.personId).toBe(personId);
  const a = (await kanks.listKankPeople()).find(p => p.id === personId)!;
  expect([a.toGet, a.toGive]).toEqual([AED(500), AED(50)]);
});

test('person B: pay a particular loan, link a payment, or just pay', async () => {
  const add = (amount: number, at: string) =>
    kanks.addKankTxn({ personName: 'B', kind: 'loan', dir: 'lent', amount: AED(amount), at: day(at) });
  const qqq = await add(100, '10-01');
  const rrr = await add(100, '10-05');
  const ttt = await add(300, '10-09');
  const id = qqq.personId;
  const loans = async () =>
    Object.fromEntries((await kanks.getKankPerson(id))!.lent.loans.map(l => [l.id, l.remaining / 100]));

  // He pays back the qqq loan
  await kanks.markKankLoanPaid(qqq.id, day('10-10'));
  expect(await loans()).toEqual({ [qqq.id]: 0, [rrr.id]: 100, [ttt.id]: 300 });
  await expect(kanks.markKankLoanPaid(qqq.id)).rejects.toThrow('already paid');

  // He pays 200: 100 linked to rrr, 100 linked to ttt
  const p = await kanks.addKankTxn({
    personId: id,
    kind: 'payment',
    dir: 'lent',
    amount: AED(200),
    at: day('10-12'),
    allocations: [
      { loanId: rrr.id, amount: AED(100) },
      { loanId: ttt.id, amount: AED(100) },
    ],
  });
  expect(await loans()).toEqual({ [qqq.id]: 0, [rrr.id]: 0, [ttt.id]: 200 });

  // Editing the payment to "just paid", with no links, pays the oldest open loans first
  await kanks.updateKankTxn(p.id, { amount: AED(200), at: day('10-12'), allocations: [] });
  expect(await loans()).toEqual({ [qqq.id]: 0, [rrr.id]: 0, [ttt.id]: 200 });

  // A plain 150 goes to the oldest open loan (ttt)
  await kanks.addKankTxn({ personId: id, kind: 'payment', dir: 'lent', amount: AED(150), at: day('10-20') });
  const d = (await kanks.getKankPerson(id))!;
  expect(d.lent.balance).toBe(AED(50));
  expect(d.lent.loans.find(l => l.id === ttt.id)!.remaining).toBe(AED(50));

  // Links can't be more than the payment
  await expect(
    kanks.addKankTxn({ personId: id, kind: 'payment', dir: 'lent', amount: AED(10), at: day('10-21'), allocations: [{ loanId: ttt.id, amount: AED(20) }] }),
  ).rejects.toThrow('more than the payment');

  // Deleting a loan frees the money paid to it for the other loans
  await kanks.deleteKankTxn(rrr.id);
  expect((await kanks.getKankPerson(id))!.lent.loans.find(l => l.id === ttt.id)!.remaining).toBe(0);
});

test('overpaying shows as extra, overdue loans are flagged', async () => {
  const { personId } = await kanks.addKankTxn({
    personName: 'C',
    kind: 'loan',
    dir: 'borrowed',
    amount: AED(100),
    at: day('01-01'),
    dueAt: day('02-01'),
  });
  let c = (await kanks.listKankPeople()).find(p => p.id === personId)!;
  expect(c.overdue).toBe(true);
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'borrowed', amount: AED(120), at: day('03-01') });
  const d = (await kanks.getKankPerson(personId))!;
  expect(d.borrowed.balance).toBe(AED(-20));
  expect(d.borrowed.payments[0].extra).toBe(AED(20));
  c = (await kanks.listKankPeople()).find(p => p.id === personId)!;
  expect(c.overdue).toBe(false);
});

test('kanks are in the backup and restore', async () => {
  const snap = await repo.exportAll();
  expect(snap.kank_people!.length).toBe(3);
  await repo.replaceAll({ ...snap, kank_people: [], kank_txns: [], kank_allocs: [] });
  expect(await kanks.listKankPeople()).toEqual([]);
  await repo.replaceAll(snap);
  expect((await kanks.listKankPeople()).map(p => p.name)).toEqual(['A', 'B', 'C']);
  // Deleting a person removes everything of theirs
  await kanks.deleteKankPerson((await kanks.listKankPeople())[1].id);
  expect((await kanks.listKankPeople()).map(p => p.name)).toEqual(['A', 'C']);
});
