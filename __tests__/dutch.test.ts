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
import { cleanCovers, memberTotals, parsePercent, PercentRow, resolvePercents, setPercent, settleUp, sharesFromCovers, splitAmounts, splitProblem } from '../src/dutch/calc';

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

test('percent boxes balance themselves (4 people)', () => {
  let rows: PercentRow[] = ['me', 'ali', 'sam', 'omar'].map(id => ({ memberId: id, fixed: null, seq: null }));
  const show = () => {
    const p = resolvePercents(rows);
    return rows.map(r => p.get(r.memberId));
  };
  expect(show()).toEqual([2500, 2500, 2500, 2500]);
  rows = setPercent(rows, 'me', 5000);
  expect(show()).toEqual([5000, 1667, 1667, 1666]);
  rows = setPercent(rows, 'ali', 2000);
  expect(show()).toEqual([5000, 2000, 1500, 1500]);
  rows = setPercent(rows, 'sam', 1000);
  expect(show()).toEqual([5000, 2000, 1000, 2000]);
  // Never past 100: Sam 40 is capped to 30.
  rows = setPercent(rows, 'sam', 4000);
  expect(show()).toEqual([5000, 2000, 3000, 0]);
  // Typing the last automatic box: the box typed first (Me) becomes automatic.
  rows = setPercent(rows, 'omar', 3000);
  expect(show()).toEqual([2000, 2000, 3000, 3000]);
  expect(rows.find(r => r.memberId === 'me')!.fixed).toBeNull();
  // Clearing a box makes it automatic again.
  rows = setPercent(rows, 'sam', null);
  expect(show()).toEqual([2500, 2000, 2500, 3000]);
});

test('group split: expenses only say who paid, split is chosen for the group', async () => {
  const gid = await dutch.createGroup({ name: 'Trip', members: [{ name: 'Ali' }, { name: 'Sam' }] });
  let g = (await dutch.getGroup(gid))!;
  expect(g.splitMode).toBe('equal');
  const [Me, Ali, Sam] = g.members.map(m => m.id);
  const at = new Date().toISOString();
  await dutch.addExpense({ groupId: gid, title: 'Snacks', amount: 6000, paidBy: Me, at, useGroup: true });
  await dutch.addExpense({ groupId: gid, title: 'Restaurant', amount: 30000, paidBy: Ali, at, useGroup: true });
  await dutch.addExpense({ groupId: gid, title: 'Petrol', amount: 14000, paidBy: Sam, at, useGroup: true });
  const bal = () => g.members.map(m => g.totals.find(t => t.memberId === m.id)!.balance);

  // Equal: 500 / 3 each.
  g = (await dutch.getGroup(gid))!;
  expect(bal().reduce((a, b) => a + b, 0)).toBe(0);
  expect(g.transfers.map(t => [t.from, t.to])).toEqual([[Me, Ali], [Sam, Ali]]);

  // Percentage: Me 50, Ali 30, Sam 20 -> parts 250 / 150 / 100.
  await dutch.setGroupSplit(gid, 'percent', [
    { memberId: Me, pct: 5000, pctSeq: 1, coveredBy: null },
    { memberId: Ali, pct: 3000, pctSeq: 2, coveredBy: null },
    { memberId: Sam, pct: null, pctSeq: null, coveredBy: null },
  ]);
  g = (await dutch.getGroup(gid))!;
  expect(bal()).toEqual([-19000, 15000, 4000]);
  expect(g.transfers).toEqual([
    { from: Me, to: Ali, amount: 15000 },
    { from: Me, to: Sam, amount: 4000 },
  ]);

  // Shares: Me pays Sam's share -> Me 2 shares, Ali 1, Sam 0 (struck out).
  await dutch.setGroupSplit(gid, 'shares', [
    { memberId: Me, pct: null, pctSeq: null, coveredBy: null },
    { memberId: Ali, pct: null, pctSeq: null, coveredBy: null },
    { memberId: Sam, pct: null, pctSeq: null, coveredBy: Me },
  ]);
  g = (await dutch.getGroup(gid))!;
  expect(g.members.map(m => g.totals.find(t => t.memberId === m.id)!.share)).toEqual([33333, 16667, 0]);
  expect(bal()).toEqual([-27333, 13333, 14000]);
  // Someone whose share is paid cannot pay for another.
  await expect(
    dutch.setGroupSplit(gid, 'shares', [
      { memberId: Me, pct: null, pctSeq: null, coveredBy: null },
      { memberId: Ali, pct: null, pctSeq: null, coveredBy: Sam },
      { memberId: Sam, pct: null, pctSeq: null, coveredBy: Me },
    ]),
  ).rejects.toThrow('pays for others');

  // "Not everyone": Sam had no drinks.
  const drinks = await dutch.addExpense({
    groupId: gid,
    title: 'Drinks',
    amount: 1000,
    paidBy: Me,
    at,
    mode: 'equal',
    members: [{ memberId: Me }, { memberId: Ali }],
  });
  const d = (await dutch.getExpense(drinks))!;
  expect([d.useGroup, d.splits.map(x => x.amount)]).toEqual([false, [500, 500]]);
  // Own split with Shares: Ali pays Me's share of the taxi.
  const taxi = await dutch.addExpense({
    groupId: gid,
    title: 'Taxi',
    amount: 900,
    paidBy: Sam,
    at,
    mode: 'shares',
    members: [{ memberId: Me, coveredBy: Ali }, { memberId: Ali }, { memberId: Sam }],
  });
  const tx = (await dutch.getExpense(taxi))!;
  expect(tx.splits.map(x => [x.value, x.amount, x.coveredBy])).toEqual([
    [0, 0, Ali],
    [2, 600, null],
    [1, 300, null],
  ]);
  await dutch.deleteExpense(taxi);

  // Back to the group split.
  await dutch.updateExpense(drinks, { groupId: gid, title: 'Drinks', amount: 1000, paidBy: Me, at, useGroup: true });
  expect((await dutch.getExpense(drinks))!.splits.length).toBe(3);

  // Everyone is in group-split expenses, so nobody can be removed.
  await expect(dutch.updateGroup(gid, { name: 'Trip', members: [{ id: Ali, name: 'Ali' }] })).rejects.toThrow('Sam');

  // Backup keeps the group split.
  const snap = JSON.parse(JSON.stringify(await repo.exportAll()));
  await dutch.deleteGroup(gid);
  await repo.replaceAll(snap);
  g = (await dutch.getGroup(gid))!;
  expect([g.splitMode, g.members.map(m => m.coveredBy)]).toEqual(['shares', [null, null, Me]]);
});

test('shares from "whose share are you paying?"', () => {
  const ids = ['me', 'ali', 'sara', 'chand'];
  expect([...sharesFromCovers(ids, { sara: 'me' }).values()]).toEqual([2, 1, 0, 1]);
  expect([...sharesFromCovers(ids, { sara: 'me', chand: 'me' }).values()]).toEqual([3, 1, 0, 0]);
  // A paid-for person cannot pay for someone else; a cover to yourself or outside the list is ignored.
  expect(cleanCovers(ids, { sara: 'me', ali: 'sara', chand: 'chand', me: 'zed' })).toEqual({ sara: 'me' });
});

test('ticket report: builds a one-page PDF', async () => {
  const { dutchTicketPdf } = require('../src/reports/dutchTicket');
  const gid = await dutch.createGroup({ name: 'Trip to Hatta ☀', members: [{ name: 'Ali' }, { name: 'Sara' }] });
  let g = (await dutch.getGroup(gid))!;
  const [Me, Ali] = g.members.map(m => m.id);
  const at = new Date().toISOString();
  await dutch.addExpense({ groupId: gid, title: 'Petrol', amount: 15000, paidBy: Me, at, useGroup: true });
  await dutch.addExpense({ groupId: gid, title: 'Lunch', amount: 9000, paidBy: Ali, at, useGroup: true });
  g = (await dutch.getGroup(gid))!;
  await dutch.addPayment(gid, g.transfers[0].from, g.transfers[0].to, 1000);
  const b64: string = await dutchTicketPdf((await dutch.getGroup(gid))!, 'AED');
  expect(b64.startsWith('JVBER')).toBe(true);
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.load(b64);
  expect(pdf.getPageCount()).toBe(1);

  // A big group: several phone-sized pages, none taller than 760 pt.
  const ids = (await dutch.getGroup(gid))!.members.map(m => m.id);
  for (let i = 0; i < 40; i++) {
    await dutch.addExpense({ groupId: gid, title: `Item ${i}`, amount: 1000 + i, paidBy: ids[i % 3], at, useGroup: true });
  }
  const big = await PDFDocument.load(await dutchTicketPdf((await dutch.getGroup(gid))!, 'AED'));
  expect(big.getPageCount()).toBeGreaterThan(1);
  for (const p of big.getPages()) expect(p.getHeight()).toBeLessThanOrEqual(760);
});

test('fair rounding: equal shares stay within 1 fil over many expenses, whoever paid', async () => {
  const gid = await dutch.createGroup({ name: 'Round', members: [{ name: 'R1' }, { name: 'R2' }] });
  const g0 = (await dutch.getGroup(gid))!;
  const ids = g0.members.map(m => m.id);
  for (let i = 0; i < 20; i++) {
    const at = new Date(Date.UTC(2026, 0, 1, i)).toISOString();
    await dutch.addExpense({ groupId: gid, title: `E${i}`, amount: 1000 + i * 37, paidBy: ids[i % 3], at, useGroup: true });
  }
  const g = (await dutch.getGroup(gid))!;
  const shares = g.totals.map(t => t.share);
  expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
  // Every expense's parts still add up to its amount.
  for (const e of g.expenses) expect(e.splits.reduce((a, x) => a + x.amount, 0)).toBe(e.amount);
});

test('Currency signs: Dirham sign in the app and PDFs, "AED" in plain text, no conversion', () => {
  const { formatMoney, formatMoneyText, plainCurrency, currencySign, DIRHAM } = require('../src/utils/money');
  const { COUNTRIES, CURRENCIES, QUICK_CURRENCIES, flag } = require('../src/utils/currencies');
  expect(formatMoney(125075, 'AED')).toBe(`${DIRHAM} 1,250.75`);
  expect(formatMoney(125075, 'USD')).toBe('$ 1,250.75');
  expect(formatMoney(125075, 'INR')).toBe('₹ 1,250.75');
  expect(formatMoneyText(125075, 'INR')).toBe('₹ 1,250.75');
  expect(formatMoney(100, 'XYZ')).toBe('XYZ 1.00'); // unknown / old typed code
  expect(flag('IN')).toBe('🇮🇳');
  // every country points at a known currency, and every quick pick is known
  for (const [iso, , code] of COUNTRIES) expect([iso, CURRENCIES[code] ? code : 'missing']).toEqual([iso, code]);
  for (const code of QUICK_CURRENCIES) expect(CURRENCIES[code]).toBeTruthy();
  expect(new Set(COUNTRIES.map((c: string[]) => c[0])).size).toBe(COUNTRIES.length);
  expect(currencySign('AED')).toBe('⃃');
  expect(formatMoneyText(-500, 'AED')).toBe('AED -5.00');
  expect(plainCurrency(`Paid ${formatMoney(500)}`)).toBe('Paid AED 5.00');
});
