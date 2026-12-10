/**
 * Money flow between the bank, books and Perse, run against a real in-memory SQLite (node:sqlite).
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

import { initDb, PRIVATE_PETTY_ID } from '../src/db/database';
import * as repo from '../src/db/repo';

const AED = (n: number) => n * 100;

test('bank, books and Perse stay consistent', async () => {
  await initDb();
  // The bank is only the total of the books.
  expect((await repo.getBank()).balance).toBe(0);

  const shop = await repo.createBook('Shop');
  await repo.addEntry({ kind: 'book', id: shop, type: 'in', amount: AED(20000), categoryId: 'cat_in_sales' });
  await repo.addEntry({ kind: 'book', id: shop, type: 'out', amount: AED(3000), categoryId: 'cat_rent' });
  expect((await repo.getBank()).balance).toBe(AED(17000));

  // Book Perse funded from the main account
  const book = (await repo.getBook(shop))!;
  const pettyRef = { kind: 'petty' as const, id: book.pettyId };
  const pid = await repo.addEntry({ ...pettyRef, type: 'in', amount: AED(5000), categoryId: null, fromMain: true });
  expect((await repo.getBank()).balance).toBe(AED(12000));
  const bookOuts = await repo.listEntries({ kind: 'book', id: shop }, { type: 'out' });
  expect(bookOuts.find(e => e.categoryId === 'cat_petty')?.amount).toBe(AED(5000));
  expect((await repo.getLedgerSummary(pettyRef)).balance).toBe(AED(5000));

  // Perse spending does not touch the bank or the book
  const spend = await repo.addEntry({ ...pettyRef, type: 'out', amount: AED(1200), categoryId: 'cat_food' });
  expect((await repo.getLedgerSummary(pettyRef)).balance).toBe(AED(3800));
  expect((await repo.getBank()).balance).toBe(AED(12000));

  // Perse from elsewhere
  await repo.addEntry({ ...pettyRef, type: 'in', amount: AED(500), categoryId: null, fromMain: false });
  expect((await repo.getBank()).balance).toBe(AED(12000));

  // Editing the funded amount mirrors to the book line
  await repo.updateEntry(pid, { amount: AED(6000) });
  expect((await repo.getBank()).balance).toBe(AED(11000));

  // Category breakdown
  const outRows = await repo.categoryBreakdown({ kind: 'book', id: shop }, 'out');
  expect(outRows.map(r => [r.name, r.total])).toEqual([
    ['Wallet', AED(6000)],
    ['Rent', AED(3000)],
  ]);

  // An independent wallet is not tied to the bank: "from main" is ignored, nothing shows in the bank
  const priv = { kind: 'petty' as const, id: PRIVATE_PETTY_ID };
  const privId = await repo.addEntry({ ...priv, type: 'in', amount: AED(1000), categoryId: null, fromMain: true });
  expect((await repo.getBank()).balance).toBe(AED(11000));
  expect(await repo.getEntry(privId)).toMatchObject({ source: 'other', linkId: null });
  expect((await repo.listBankActivity()).every(a => a.src === 'book')).toBe(true);
  await repo.deleteEntry(privId);

  // Deleting the book line removes the Perse-in too (not while that would take the Perse below 0)
  const line = (await repo.listEntries({ kind: 'book', id: shop }, { categoryId: 'cat_petty' }))[0];
  await expect(repo.deleteEntry(line.id)).rejects.toThrow('below 0');
  await expect(repo.updateEntry(line.id, { amount: AED(100) })).rejects.toThrow('below 0');
  await repo.deleteEntry(spend);
  await repo.deleteEntry(line.id);
  expect(await repo.getEntry(pid)).toBeNull();
  expect((await repo.getBank()).balance).toBe(AED(17000));

  // Backup round trip
  const snap = await repo.exportAll();
  await repo.replaceAll(snap);
  expect((await repo.getBank()).balance).toBe(AED(17000));
  expect((await repo.listBooks()).length).toBe(1);

  // Deleting the book removes its effect on the bank
  await repo.deleteBook(shop);
  expect((await repo.getBank()).balance).toBe(0);
});

test('any number of independent Perse wallets', async () => {
  const start = (await repo.getBank()).balance;
  const driver = await repo.createPrivatePetty('Driver');
  const office = await repo.createPrivatePetty('Office');
  await repo.addEntry({ kind: 'petty', id: driver, type: 'in', amount: AED(2000), categoryId: null, fromMain: true });
  await repo.addEntry({ kind: 'petty', id: driver, type: 'out', amount: AED(300), categoryId: 'cat_fuel' });
  await repo.addEntry({ kind: 'petty', id: office, type: 'in', amount: AED(700), categoryId: null, fromMain: false });

  const list = await repo.listPrivatePetties();
  expect(list.map(p => [p.name, p.balance])).toEqual([
    ['Wallet', 0],
    ['Driver', AED(1700)],
    ['Office', AED(700)],
  ]);
  expect((await repo.getBank()).balance).toBe(start);

  // Independent wallets show up for quick entry
  expect((await repo.listLedgers()).filter(l => !l.bookId).map(l => l.name)).toEqual(['Wallet', 'Driver', 'Office']);

  await repo.deletePrivatePetty(driver);
  expect((await repo.listPrivatePetties()).length).toBe(2);
  await repo.deletePrivatePetty(PRIVATE_PETTY_ID);
  await repo.deletePrivatePetty(office);
  expect(await repo.getQuickLedger()).toBeNull();
});

test('a Perse never goes below 0', async () => {
  const w = await repo.createPrivatePetty('Wife');
  const ref = { kind: 'petty' as const, id: w };
  await expect(repo.addEntry({ ...ref, type: 'out', amount: AED(1), categoryId: null })).rejects.toThrow('Nothing left');
  const a = await repo.addEntry({ ...ref, type: 'in', amount: AED(500), categoryId: null, fromMain: false });
  await repo.addEntry({ ...ref, type: 'in', amount: AED(300), categoryId: null, fromMain: false });
  const s1 = await repo.addEntry({ ...ref, type: 'out', amount: AED(600), categoryId: 'cat_food' });
  await expect(repo.addEntry({ ...ref, type: 'out', amount: AED(201), categoryId: null })).rejects.toThrow('Only 200.00 left');

  // Edits: a bigger spend, or less money added, can't take it below 0
  await expect(repo.updateEntry(s1, { amount: AED(801) })).rejects.toThrow('Only 200.00 left');
  await repo.updateEntry(s1, { amount: AED(800) });
  await expect(repo.updateEntry(a, { amount: AED(499) })).rejects.toThrow('below 0');
  await expect(repo.deleteEntry(a)).rejects.toThrow('below 0');
  await repo.updateEntry(s1, { amount: AED(100) });
  await repo.deleteEntry(a);
  expect((await repo.getLedgerSummary(ref)).balance).toBe(AED(200));
  // Deleting a spend never deletes anything else
  await repo.deleteEntry(s1);
  expect((await repo.getLedgerSummary(ref)).balance).toBe(AED(300));
});

test('Remove cash: from a book wallet back to its book, from an independent wallet just out; not spending', async () => {
  const shop = await repo.createBook('Remove book');
  const ref = { kind: 'petty' as const, id: (await repo.getBook(shop))!.pettyId };
  const bookRef = { kind: 'book' as const, id: shop };
  await repo.addEntry({ ...bookRef, type: 'in', amount: AED(1000), categoryId: null });
  const bank0 = (await repo.getBank()).balance;
  await repo.addEntry({ ...ref, type: 'in', amount: AED(500), categoryId: null, fromMain: true });
  await repo.addEntry({ ...ref, type: 'out', amount: AED(100), categoryId: 'cat_food' });
  const back = await repo.addEntry({ ...ref, type: 'out', amount: AED(150), categoryId: null, fromMain: true });
  await repo.addEntry({ ...ref, type: 'out', amount: AED(50), categoryId: null, fromMain: false });
  await expect(repo.addEntry({ ...ref, type: 'out', amount: AED(201), categoryId: null, fromMain: false })).rejects.toThrow(
    'Only 200.00 left',
  );

  expect(await repo.getLedgerSummary(ref)).toMatchObject({ totalIn: AED(500), totalOut: AED(100), removed: AED(200), balance: AED(200) });
  expect((await repo.getBank()).balance).toBe(bank0 - AED(500) + AED(150));
  expect((await repo.getLedgerSummary(bookRef)).balance).toBe(AED(1000) - AED(500) + AED(150));
  expect((await repo.categoryBreakdown(ref, 'out')).map(r => r.total)).toEqual([AED(100)]);

  // Editing / deleting the removal is mirrored in the book (and so the bank)
  await repo.updateEntry(back, { amount: AED(100) });
  expect((await repo.getBank()).balance).toBe(bank0 - AED(500) + AED(100));
  await repo.deleteEntry(back);
  expect((await repo.getBank()).balance).toBe(bank0 - AED(500));
  expect((await repo.getLedgerSummary(ref)).balance).toBe(AED(350));

  // Independent wallet: add / remove never touch the bank
  const w = await repo.createPrivatePetty('Remove');
  const own = { kind: 'petty' as const, id: w };
  const bank1 = (await repo.getBank()).balance;
  await repo.addEntry({ ...own, type: 'in', amount: AED(300), categoryId: null, fromMain: false });
  await repo.addEntry({ ...own, type: 'out', amount: AED(100), categoryId: null, fromMain: false });
  expect((await repo.getBank()).balance).toBe(bank1);
  const p = (await repo.listPrivatePetties()).find(x => x.id === w)!;
  expect([p.totalIn, p.totalOut, p.removed, p.balance]).toEqual([AED(300), 0, AED(100), AED(200)]);
});

test('Returned: money goes back to the Perse, the spend stays, totals and categories come down', async () => {
  const w = await repo.createPrivatePetty('Returns');
  const ref = { kind: 'petty' as const, id: w };
  await repo.addEntry({ ...ref, type: 'in', amount: AED(850), categoryId: null, fromMain: false });
  const food = await repo.addEntry({ ...ref, type: 'out', amount: AED(100), categoryId: 'cat_food', note: 'abc' });
  await repo.addEntry({ ...ref, type: 'out', amount: AED(500), categoryId: 'cat_food' });

  const r1 = await repo.addReturn({ spendId: food, amount: AED(40) });
  await expect(repo.addReturn({ spendId: food, amount: AED(61) })).rejects.toThrow('Only 60.00');
  const r2 = await repo.addReturn({ spendId: food, amount: AED(60) });
  await expect(repo.addReturn({ spendId: food, amount: AED(1) })).rejects.toThrow('already fully returned');

  expect(await repo.getLedgerSummary(ref)).toMatchObject({ totalIn: AED(850), totalOut: AED(500), removed: 0, balance: AED(350) });
  expect((await repo.categoryBreakdown(ref, 'out')).map(r => [r.name, r.total, r.count])).toEqual([['Food', AED(500), 2]]);
  expect(await repo.returnedBySpend(w)).toEqual({ [food]: AED(100) });
  expect((await repo.listEntries(ref, { type: 'in' })).length).toBe(1); // money added: not the returns
  const card = (await repo.listPrivatePetties()).find(p => p.id === w)!;
  expect([card.totalIn, card.totalOut, card.balance]).toEqual([AED(850), AED(500), AED(350)]);

  // Rules on edits
  await expect(repo.updateEntry(food, { amount: AED(99) })).rejects.toThrow('100.00 of this was already returned');
  await expect(repo.updateEntry(r1, { amount: AED(41) })).rejects.toThrow('Only 40.00');
  await repo.updateEntry(r1, { amount: AED(30) });
  await repo.updateEntry(food, { categoryId: 'cat_shopping' });
  expect((await repo.listReturns(food)).map(e => [e.categoryId, e.amount])).toEqual([
    ['cat_shopping', AED(30)],
    ['cat_shopping', AED(60)],
  ]);

  // Deleting a return takes the money back out; deleting the spend deletes its returns
  await repo.deleteEntry(r2);
  expect((await repo.getLedgerSummary(ref)).balance).toBe(AED(280));
  await repo.deleteEntry(food);
  expect(await repo.listReturns(food)).toEqual([]);
  expect((await repo.getLedgerSummary(ref)).balance).toBe(AED(350));

  // Backup keeps the link
  const again = await repo.addEntry({ ...ref, type: 'out', amount: AED(50), categoryId: null });
  await repo.addReturn({ spendId: again, amount: AED(50) });
  await repo.replaceAll(await repo.exportAll());
  expect(await repo.returnedBySpend(w)).toEqual({ [again]: AED(50) });
});

test('months: totals per month for all books, and per book', async () => {
  const { ymList, ymRange, ymLabel, ymAdd } = require('../src/utils/month');
  expect(ymList('2026-11', '2026-08')).toEqual(['2026-11', '2026-10', '2026-09', '2026-08']);
  expect(ymAdd('2026-01', -2)).toBe('2025-11');
  expect(ymLabel('2026-12')).toBe('Dec 2026');

  const a = await repo.createBook('Month A');
  const b = await repo.createBook('Month B');
  const at = (d: string) => new Date(`${d}T10:00:00`).toISOString();
  await repo.addEntry({ kind: 'book', id: a, type: 'in', amount: AED(1000), categoryId: null, at: at('2026-10-05') });
  await repo.addEntry({ kind: 'book', id: a, type: 'out', amount: AED(300), categoryId: 'cat_food', at: at('2026-10-31') });
  await repo.addEntry({ kind: 'book', id: b, type: 'out', amount: AED(450), categoryId: null, at: at('2026-10-15') });
  await repo.addEntry({ kind: 'book', id: b, type: 'in', amount: AED(500), categoryId: null, at: at('2026-11-01') });

  const oct = ymRange('2026-10');
  expect(await repo.booksTotals(oct.from, oct.to)).toEqual({ totalIn: AED(1000), totalOut: AED(750), count: 3 });
  expect((await repo.booksInPeriod(oct.from, oct.to)).map(x => [x.name, x.totalIn, x.totalOut])).toEqual([
    ['Month A', AED(1000), AED(300)],
    ['Month B', 0, AED(450)],
  ]);
  expect((await repo.listEntries({ kind: 'book', id: b }, { from: oct.from, to: oct.to })).map(e => e.amount)).toEqual([AED(450)]);
  expect((await repo.categoryBreakdown({ kind: 'book', id: a }, 'out', oct.from, oct.to)).map(r => r.total)).toEqual([AED(300)]);
});

test('logs: added, edited, deleted and returned are kept, also after the entry is gone', async () => {
  const { listLogs } = require('../src/db/logs');
  const { addKankTxn, deleteKankTxn } = require('../src/db/kanks');
  const book = await repo.createBook('Log book');
  const perse = await repo.createPrivatePetty('Log Perse');
  const start = (await listLogs()).length;

  const sale = await repo.addEntry({ kind: 'book', id: book, type: 'in', amount: AED(200), categoryId: null, note: 'sale' });
  await repo.updateEntry(sale, { amount: AED(250), categoryId: 'cat_in_sales' });
  await repo.updateEntry(sale, { note: 'sale' }); // nothing changed: no log
  await repo.addEntry({ kind: 'petty', id: perse, type: 'in', amount: AED(100), categoryId: null, fromMain: true });
  const spend = await repo.addEntry({ kind: 'petty', id: perse, type: 'out', amount: AED(40), categoryId: 'cat_food' });
  await repo.addReturn({ spendId: spend, amount: AED(10) });
  await repo.deleteEntry(spend);
  const loan = await addKankTxn({ personName: 'Log Person', kind: 'loan', dir: 'lent', amount: AED(5), at: new Date().toISOString() });
  await deleteKankTxn(loan.id);

  const all = await listLogs();
  const logs = all.slice(0, all.length - start).reverse();
  const line = (l: any) => `${l.action} ${l.what} ${l.placeName} ${l.type} ${l.amount}`;
  expect(logs.map(line)).toEqual([
    `added cash_in Log book in ${AED(200)}`,
    `edited cash_in Log book in ${AED(250)}`,
    `added cash_added Log Perse in ${AED(100)}`,
    `added spend Log Perse out ${AED(40)}`,
    `added returned Log Perse in ${AED(10)}`,
    `deleted spend Log Perse out ${AED(40)}`,
    `added loan Log Person out ${AED(5)}`,
    `deleted loan Log Person out ${AED(5)}`,
  ]);
  expect(logs[1].oldAmount).toBe(AED(200));
  expect(logs[1].detail).toBe('Category: none → Sales');
  expect(logs[5].category).toBe('Food');
  expect(logs[5].detail).toContain('returns');

  // Home logs leave Kanks out; the Kanks log has Kanks only.
  const main = await listLogs({ scope: 'main' });
  const kanksOnly = await listLogs({ scope: 'kanks' });
  expect(main.some((l: any) => l.placeKind === 'kank')).toBe(false);
  expect(kanksOnly.length).toBeGreaterThan(0);
  expect(kanksOnly.every((l: any) => l.placeKind === 'kank')).toBe(true);
  expect(main.length + kanksOnly.length).toBe(all.length);

  // A blocked change is not logged (the whole change is undone).
  const n = (await listLogs()).length;
  await expect(repo.addEntry({ kind: 'petty', id: perse, type: 'out', amount: AED(999), categoryId: null })).rejects.toThrow();
  expect((await listLogs()).length).toBe(n);

  // Backups keep the logs.
  const snap = await repo.exportAll();
  expect(snap.logs?.length).toBe(n);
  await repo.replaceAll(snap);
  expect((await listLogs()).length).toBe(n);
});

test('an older backup that still says "Perse" comes back as "Wallet"; names the user chose stay', async () => {
  const book = await repo.createBook('Shop R');
  const mine = await repo.createPrivatePetty('Perse money');
  const snap: any = await repo.exportAll();
  // Make it look like a backup from before the rename.
  snap.categories = snap.categories.map((c: any) => (c.id === 'cat_petty' ? { ...c, name: 'Perse' } : c));
  snap.petty_wallets = snap.petty_wallets.map((p: any) =>
    p.id === 'petty_private' ? { ...p, name: 'Perse' } : p.book_id === book ? { ...p, name: 'Shop R Perse' } : p,
  );
  await repo.replaceAll(snap);
  const { query } = require('../src/db/database');
  const name = async (where: string, arg: string) =>
    (await query(`SELECT name FROM petty_wallets WHERE ${where} = ?`, [arg]))[0]?.name;
  if (snap.petty_wallets.some((p: any) => p.id === 'petty_private')) expect(await name('id', 'petty_private')).toBe('Wallet');
  expect(await name('book_id', book)).toBe('Shop R Wallet');
  expect(await name('id', mine)).toBe('Perse money');
  expect((await repo.listCategories()).find(c => c.id === 'cat_petty')?.name).toBe('Wallet');
  expect(mine).toBeTruthy();
});

test('book cash out with category Wallet goes into that book\'s wallet', async () => {
  const id = await repo.createBook('Wallet test book');
  const book = (await repo.getBook(id))!;
  const bookRef = { kind: 'book' as const, id };
  const walletRef = { kind: 'petty' as const, id: book.pettyId };
  const bank0 = (await repo.getBank()).balance;

  const entryId = await repo.addEntry({ ...bookRef, type: 'out', amount: AED(300), categoryId: 'cat_petty', note: 'for the week' });

  // Wallet: money added, taken from the main account
  const wallet = await repo.getLedgerSummary(walletRef);
  expect(wallet).toMatchObject({ totalIn: AED(300), balance: AED(300) });
  const added = await repo.getEntry(entryId);
  expect(added).toMatchObject({ ledgerKind: 'petty', type: 'in', source: 'bank', categoryId: null });
  // Book: one linked "Wallet" cash out; the bank goes down through the book
  const lines = await repo.listEntries(bookRef);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ type: 'out', amount: AED(300), categoryId: 'cat_petty', subcategoryId: null, linkId: entryId });
  expect((await repo.getBank()).balance).toBe(bank0 - AED(300));

  // Deleting the book line removes both sides
  await repo.deleteEntry(lines[0].id);
  expect((await repo.getLedgerSummary(walletRef)).balance).toBe(0);
  expect((await repo.getBank()).balance).toBe(bank0);
});

test('wallet rule: 100 added, 90 spent -> only 10 can be spent until more cash is added', async () => {
  const id = await repo.createBook('Rule book');
  const book = (await repo.getBook(id))!;
  const wallet = { kind: 'petty' as const, id: book.pettyId };
  // 100 into the book's wallet from the book (Cash out, category Wallet)
  await repo.addEntry({ kind: 'book', id, type: 'out', amount: AED(100), categoryId: 'cat_petty' });
  await repo.addEntry({ ...wallet, type: 'out', amount: AED(90), categoryId: 'cat_food' });
  // more than the 10 left: refused, nothing saved
  await expect(repo.addEntry({ ...wallet, type: 'out', amount: AED(11), categoryId: 'cat_food' })).rejects.toThrow('Only 10.00 left');
  expect((await repo.getLedgerSummary(wallet)).balance).toBe(AED(10));
  // exactly what is left: fine
  await repo.addEntry({ ...wallet, type: 'out', amount: AED(10), categoryId: 'cat_food' });
  await expect(repo.addEntry({ ...wallet, type: 'out', amount: AED(1), categoryId: null })).rejects.toThrow('Nothing left');
  // after Add cash (Money added tab) it can be spent again
  await repo.addEntry({ ...wallet, type: 'in', amount: AED(20), categoryId: null, fromMain: false });
  await repo.addEntry({ ...wallet, type: 'out', amount: AED(20), categoryId: 'cat_food' });
  // and after money from the book
  await repo.addEntry({ kind: 'book', id, type: 'out', amount: AED(5), categoryId: 'cat_petty' });
  await repo.addEntry({ ...wallet, type: 'out', amount: AED(5), categoryId: null });
  expect((await repo.getLedgerSummary(wallet)).balance).toBe(0);
});

test('v13: old bank links of independent wallets are undone, book wallets keep theirs', async () => {
  const { run, query, transaction, unlinkWalletsFromBank, MAIN_BANK_ID } = require('../src/db/database');
  const w = await repo.createPrivatePetty('Old linked');
  const now = new Date().toISOString();
  // How it was saved before: a wallet cash in "from main account" and its bank withdrawal.
  await run(
    `INSERT INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, note, at, source, link_id, created_at, updated_at)
     VALUES ('old_in', 'petty', ?, 'in', 4000, NULL, NULL, ?, 'bank', 'old_bank', ?, ?)`,
    [w, now, now, now],
  );
  await run(
    `INSERT INTO bank_txns (id, account_id, type, kind, amount, note, at, link_id, created_at)
     VALUES ('old_bank', ?, 'out', 'petty', 4000, NULL, ?, 'old_in', ?)`,
    [MAIN_BANK_ID, now, now],
  );
  const shop = await repo.createBook('Keeps link');
  const bw = (await repo.getBook(shop))!.pettyId;
  await repo.addEntry({ kind: 'book', id: shop, type: 'in', amount: AED(100), categoryId: null });
  const bookIn = await repo.addEntry({ kind: 'petty', id: bw, type: 'in', amount: AED(50), categoryId: null, fromMain: true });

  await transaction(unlinkWalletsFromBank);
  expect(await repo.getEntry('old_in')).toMatchObject({ source: 'other', linkId: null, amount: 4000 });
  expect(await query("SELECT id FROM bank_txns WHERE id = 'old_bank'")).toHaveLength(0);
  expect((await repo.getLedgerSummary({ kind: 'petty', id: w })).balance).toBe(4000);
  expect(await repo.getEntry(bookIn)).toMatchObject({ source: 'bank' });
  expect((await repo.getEntry(bookIn))!.linkId).toBeTruthy();
});

test('charts: money counted once (wallet funding skipped, returns taken off), slices add up', async () => {
  const { groupSlices, filterPath, total, NONE } = require('../src/charts/group');
  const before = await repo.listChartEntries('out');
  const book = await repo.createBook('Chart book');
  const resto = (await repo.addSubcategory('cat_food', 'Chart resto')).id;
  // Book cash out 200 to its wallet (skipped), spend 150 there with a 50 return, plus a book cash out 300
  const bw = (await repo.getBook(book))!.pettyId;
  await repo.addEntry({ kind: 'book', id: book, type: 'in', amount: AED(1000), categoryId: null });
  await repo.addEntry({ kind: 'petty', id: bw, type: 'in', amount: AED(200), categoryId: null, fromMain: true });
  const spend = await repo.addEntry({ kind: 'petty', id: bw, type: 'out', amount: AED(150), categoryId: 'cat_food', subcategoryId: resto });
  await repo.addReturn({ spendId: spend, amount: AED(50) });
  await repo.addEntry({ kind: 'book', id: book, type: 'out', amount: AED(300), categoryId: 'cat_food' });

  const rows = (await repo.listChartEntries('out')).filter((e: any) => !before.some((b: any) => b.id === e.id));
  expect(total(rows)).toBe(AED(400));
  expect(groupSlices(rows, 'category').map((s: any) => [s.key, s.amount])).toEqual([['cat_food', AED(400)]]);
  const food = filterPath(rows, { categoryId: 'cat_food' });
  expect(groupSlices(food, 'subcategory').map((s: any) => [s.key, s.amount])).toEqual([
    [resto, AED(100)],
    [NONE, AED(300)],
  ]);
  expect(groupSlices(food, 'firm').map((s: any) => [s.name, s.amount])).toEqual([['No firm', AED(400)]]);
  expect(total(await repo.listChartEntries('in')) >= AED(1000)).toBe(true);
});
