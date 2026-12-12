/**
 * Managers: sub-categories, firms and people on entries, run against a real in-memory SQLite (node:sqlite).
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
import * as repo from '../src/db/repo';
import * as dutch from '../src/db/dutch';
import * as parties from '../src/db/parties';
import { listLogs } from '../src/db/logs';
import { memberTotals, parsePercent, settleUp, splitAmounts, splitProblem } from '../src/dutch/calc';

beforeAll(() => initDb());

test('split: equal leftover goes to the payer, parts add up', () => {
  const m = [{ memberId: 'a' }, { memberId: 'b' }, { memberId: 'c' }];
  const p = splitAmounts(10000, 'equal', m, 'b')!;
  expect([p.get('a'), p.get('b'), p.get('c')]).toEqual([3333, 3334, 3333]);
  // Payer not sharing: first person gets the leftover.
  const q = splitAmounts(10000, 'equal', m, 'z')!;
  expect(q.get('a')).toBe(3334);
  // Shares where the payer has 0 shares.
  const r = splitAmounts(1000, 'shares', [{ memberId: 'a', value: 0 }, { memberId: 'b', value: 3 }], 'a')!;
  expect([r.get('a'), r.get('b')]).toEqual([0, 1000]);
});

test('split rules: percent must make 100, shares need one > 0', () => {
  expect(splitProblem(100, 'percent', [{ memberId: 'a', value: 5000 }, { memberId: 'b', value: 4000 }])).toMatch('90');
  expect(splitProblem(100, 'percent', [{ memberId: 'a', value: 5000 }, { memberId: 'b', value: 5000 }])).toBeNull();
  expect(splitProblem(100, 'shares', [{ memberId: 'a', value: 0 }])).toMatch('share');
  expect(splitProblem(0, 'equal', [{ memberId: 'a' }])).toMatch('amount');
  expect(splitProblem(100, 'equal', [])).toMatch('Tick');
  expect([parsePercent('33.33'), parsePercent('50'), parsePercent('1.234'), parsePercent('')]).toEqual([3333, 5000, null, 0]);
});

test('settle up: fewest payments', () => {
  const t = settleUp([
    { memberId: 'A', balance: 125000 },
    { memberId: 'B', balance: -40000 },
    { memberId: 'C', balance: -85000 },
  ]);
  expect(t).toEqual([
    { from: 'C', to: 'A', amount: 85000 },
    { from: 'B', to: 'A', amount: 40000 },
  ]);
  expect(memberTotals(['A'], [], [{ from: 'A', to: 'B', amount: 5 }]).find(x => x.memberId === 'B')!.balance).toBe(-5);
});

test('the worked example: Hotel / Food / Fuel, then settle up and backup', async () => {
  const gid = await dutch.createGroup({ name: 'Goa', members: [{ name: 'Bilal' }, { name: 'Chand' }] });
  let g = (await dutch.getGroup(gid))!;
  expect(g.members.map(m => m.name)).toEqual(['Me', 'Bilal', 'Chand']);
  const [A, B, C] = g.members.map(m => m.id);
  const at = new Date().toISOString();
  await dutch.addExpense({ groupId: gid, title: 'Hotel', amount: 300000, paidBy: A, mode: 'equal', at, members: [{ memberId: A }, { memberId: B }, { memberId: C }] });
  await dutch.addExpense({
    groupId: gid,
    title: 'Food',
    amount: 120000,
    paidBy: B,
    mode: 'percent',
    at,
    members: [{ memberId: A, value: 5000 }, { memberId: B, value: 2500 }, { memberId: C, value: 2500 }],
  });
  const fuel = await dutch.addExpense({
    groupId: gid,
    title: 'Fuel',
    amount: 90000,
    paidBy: C,
    mode: 'shares',
    at,
    members: [{ memberId: A, value: 1 }, { memberId: B, value: 2 }, { memberId: C, value: 3 }],
  });
  g = (await dutch.getGroup(gid))!;
  expect(g.total).toBe(510000);
  const by = (id: string) => g.totals.find(t => t.memberId === id)!;
  expect([by(A).paid, by(A).share, by(A).balance]).toEqual([300000, 175000, 125000]);
  expect([by(B).balance, by(C).balance]).toEqual([-40000, -85000]);
  expect(g.transfers).toEqual([
    { from: C, to: A, amount: 85000 },
    { from: B, to: A, amount: 40000 },
  ]);

  // New people went into the People list.
  expect((await parties.listParties('person')).map(p => p.name)).toEqual(expect.arrayContaining(['Bilal', 'Chand']));

  // Mark as paid
  await dutch.addPayment(gid, C, A, 85000);
  g = (await dutch.getGroup(gid))!;
  expect(g.transfers).toEqual([{ from: B, to: A, amount: 40000 }]);
  const pay = await dutch.addPayment(gid, B, A, 40000);
  g = (await dutch.getGroup(gid))!;
  expect([g.transfers, g.settled]).toEqual([[], true]);
  await dutch.deletePayment(pay);
  expect((await dutch.getGroup(gid))!.settled).toBe(false);

  // A member in an expense cannot be removed.
  await expect(dutch.updateGroup(gid, { name: 'Goa', members: [{ id: B, name: 'Bilal' }] })).rejects.toThrow('Chand');

  // Edit and delete an expense
  await dutch.updateExpense(fuel, { groupId: gid, title: 'Fuel', amount: 60000, paidBy: C, mode: 'equal', at, members: [{ memberId: B }, { memberId: C }] });
  expect((await dutch.getExpense(fuel))!.splits.map(s => s.amount)).toEqual([30000, 30000]);
  await dutch.deleteExpense(fuel);
  expect((await dutch.getGroup(gid))!.expenses.length).toBe(2);

  // Logs: Go Dutch only, not in the Home logs.
  expect((await listLogs({ scope: 'dutch' })).length).toBeGreaterThanOrEqual(7);
  expect((await listLogs({ scope: 'main' })).some(l => l.placeKind === 'dutch')).toBe(false);

  // Backup and restore
  const snap = JSON.parse(JSON.stringify(await repo.exportAll()));
  await dutch.deleteGroup(gid);
  expect(await dutch.getGroup(gid)).toBeNull();
  await repo.replaceAll(snap);
  const back = (await dutch.getGroup(gid))!;
  expect([back.name, back.total, back.members.length, back.payments.length]).toEqual(['Goa', 420000, 3, 1]);

  // A person deleted from People stays in the group under the same name.
  const bilal = back.members.find(m => m.name === 'Bilal')!;
  await parties.deleteParty('person', bilal.personId!);
  expect((await dutch.getGroup(gid))!.members.map(m => m.name)).toContain('Bilal');
  expect((await dutch.listGroups()).find(x => x.id === gid)!.myBalance).toBeGreaterThan(0);
});
