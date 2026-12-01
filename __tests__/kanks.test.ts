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
  // Paid 20 over: nothing open on this side, the 20 is added to the other side (they owe me 20)
  expect(d.borrowed.balance).toBe(0);
  expect(d.borrowed.extra).toBe(AED(20));
  expect(d.lent.balance).toBe(AED(20));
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

test('a person added from Kanks is marked, even before any loan', async () => {
  const id = await kanks.createKankPerson({ name: 'Later Larry' });
  const p = (await kanks.listKankPeople()).find(x => x.id === id)!;
  expect(p.inKanks).toBe(true);
  expect(p.count).toBe(0);
  await expect(kanks.createKankPerson({ name: 'later larry' })).rejects.toThrow('already in Kanks');
});

test('adding a People-manager person in Kanks reuses them and marks them', async () => {
  const { createParty } = require('../src/db/parties');
  const pid = await createParty('person', { name: 'Book Bob' });
  expect((await kanks.listKankPeople()).find(x => x.id === pid)!.inKanks).toBe(false);
  const id = await kanks.createKankPerson({ name: 'book bob' });
  expect(id).toBe(pid);
  expect((await kanks.listKankPeople()).find(x => x.id === pid)!.inKanks).toBe(true);
});

test('in_kanks survives backup and restore', async () => {
  const id = await kanks.createKankPerson({ name: 'Backup Betty' });
  const snap = await repo.exportAll();
  await repo.replaceAll(snap);
  expect((await kanks.listKankPeople()).find(x => x.id === id)!.inKanks).toBe(true);
});

// ---------- Extra: paid more than was owed moves to the other side ----------

async function sides(personId: string) {
  const d = (await kanks.getKankPerson(personId))!;
  const extras = [...d.lent.loans, ...d.borrowed.loans].filter(l => l.extraOf);
  return { d, owesMe: Math.max(0, d.lent.balance), iOwe: Math.max(0, d.borrowed.balance), extras };
}

test('Received more than owed: the extra goes to You owe, and follows edits and deletes', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'Extra Ed', kind: 'loan', dir: 'lent', amount: AED(200), at: day('11-01') });
  const pay = await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(300), at: day('11-05') });
  let x = await sides(personId);
  expect([x.owesMe, x.iOwe]).toEqual([0, AED(100)]);
  expect(x.extras).toHaveLength(1);
  expect(x.extras[0]).toMatchObject({ dir: 'borrowed', amount: AED(100), extraOf: pay.id, at: day('11-05') });
  const p = (await kanks.listKankPeople()).find(q => q.id === personId)!;
  expect(p.toGive).toBe(AED(100));

  // Edit up and down
  await kanks.updateKankTxn(pay.id, { amount: AED(350), at: day('11-05') });
  x = await sides(personId);
  expect([x.owesMe, x.iOwe, x.extras.length]).toEqual([0, AED(150), 1]);
  await kanks.updateKankTxn(pay.id, { amount: AED(200), at: day('11-05') });
  x = await sides(personId);
  expect([x.owesMe, x.iOwe, x.extras.length]).toEqual([0, 0, 0]);
  await kanks.updateKankTxn(pay.id, { amount: AED(300), at: day('11-05') });

  // The Extra loan cannot be changed directly
  const extraId = (await sides(personId)).extras[0].id;
  await expect(kanks.updateKankTxn(extraId, { amount: AED(1), at: day('11-05') })).rejects.toThrow(kanks.EXTRA_LOCKED);
  await expect(kanks.deleteKankTxn(extraId)).rejects.toThrow(kanks.EXTRA_LOCKED);

  // Delete the payment: the extra goes too
  await kanks.deleteKankTxn(pay.id);
  x = await sides(personId);
  expect([x.owesMe, x.iOwe, x.extras.length]).toEqual([AED(200), 0, 0]);
});

test('Paid back more than owed: the extra goes to Owes you', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'Extra Eve', kind: 'loan', dir: 'borrowed', amount: AED(500), at: day('11-01') });
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'borrowed', amount: AED(600), at: day('11-02') });
  const x = await sides(personId);
  expect([x.owesMe, x.iOwe]).toEqual([AED(100), 0]);
  expect(x.extras[0].dir).toBe('lent');
});

test('Deleting or shrinking a loan makes the payment extra', async () => {
  const { personId, id: loanId } = await kanks.addKankTxn({ personName: 'Extra Ella', kind: 'loan', dir: 'lent', amount: AED(200), at: day('11-01') });
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(200), at: day('11-02') });
  await kanks.updateKankTxn(loanId, { amount: AED(150), at: day('11-01') });
  expect((await sides(personId)).iOwe).toBe(AED(50));
  await kanks.deleteKankTxn(loanId);
  expect((await sides(personId)).iOwe).toBe(AED(200));
});

test('Paying the Extra back, then lowering the first payment, moves money back the other way', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'Extra Eli', kind: 'loan', dir: 'lent', amount: AED(200), at: day('11-01') });
  const pay = await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(300), at: day('11-02') });
  const extra = (await sides(personId)).extras[0];
  await kanks.markKankLoanPaid(extra.id, day('11-03')); // I gave the 100 back
  let x = await sides(personId);
  expect([x.owesMe, x.iOwe]).toEqual([0, 0]);
  // Typo fixed: they really paid only 200, so the 100 I gave back is now owed to me
  await kanks.updateKankTxn(pay.id, { amount: AED(200), at: day('11-02') });
  x = await sides(personId);
  expect([x.owesMe, x.iOwe]).toEqual([AED(100), 0]);
});

test('Older data with a "paid extra" is converted by syncAllKankExtras, and survives backup', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'Old Olly', kind: 'loan', dir: 'lent', amount: AED(200), at: day('10-01') });
  const { getDb } = require('../src/db/database');
  // A payment written the old way (no sync)
  await getDb().execute(
    `INSERT INTO kank_txns (id, person_id, kind, dir, amount, note, at, due_at, created_at, updated_at)
     VALUES ('old-pay', ?, 'payment', 'lent', ?, NULL, ?, NULL, ?, ?)`,
    [personId, AED(300), day('10-02'), day('10-02'), day('10-02')],
  );
  expect((await sides(personId)).iOwe).toBe(0);
  await kanks.syncAllKankExtras();
  expect((await sides(personId)).iOwe).toBe(AED(100));
  await kanks.syncAllKankExtras(); // running again changes nothing
  expect((await sides(personId)).extras).toHaveLength(1);

  await repo.replaceAll(await repo.exportAll());
  const x = await sides(personId);
  expect(x.extras).toHaveLength(1);
  expect(x.extras[0].extraOf).toBe('old-pay');
});

test('Extra history: before / after / then / now, as in the two examples', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'History Hana', kind: 'loan', dir: 'lent', amount: AED(1000), at: day('09-01') });
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(1200), at: day('09-02') }); // 200 extra -> you owe
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'borrowed', amount: AED(100), at: day('09-03') }); // you owe 100
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'borrowed', amount: AED(500), at: day('09-04') }); // 400 extra -> owes you
  await kanks.addKankTxn({ personId, kind: 'payment', dir: 'lent', amount: AED(100), at: day('09-05') }); // owes you 300
  const b = await kanks.getKankExtraHistory(personId);
  expect(b).toHaveLength(2);
  expect(b[0]).toMatchObject({
    extra: AED(200),
    movedTo: 'borrowed',
    before: { owesYou: AED(1000), youOwe: 0 },
    after: { owesYou: 0, youOwe: AED(200) },
    now: { owesYou: 0, youOwe: AED(100) },
  });
  expect(b[0].then.map(x => x.txn.amount)).toEqual([AED(100)]);
  expect(b[1]).toMatchObject({
    extra: AED(400),
    movedTo: 'lent',
    before: { owesYou: 0, youOwe: AED(100) },
    after: { owesYou: AED(400), youOwe: 0 },
    now: { owesYou: AED(300), youOwe: 0 },
  });
  // The person's totals match the last "Now"
  const p = (await kanks.listKankPeople()).find(x => x.id === personId)!;
  expect([Math.max(0, p.toGet), Math.max(0, p.toGive)]).toEqual([AED(300), 0]);
});
