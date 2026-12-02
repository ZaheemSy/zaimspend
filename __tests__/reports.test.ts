/**
 * Reports: books / Perse and Kanks PDF + Excel, run against a real in-memory SQLite (node:sqlite).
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

import { strFromU8, unzipSync } from 'fflate';
import { initDb } from '../src/db/database';
import * as repo from '../src/db/repo';
import * as parties from '../src/db/parties';
import { booksLayout, buildBooksDoc, buildBooksSheets, defaultBooksOptions, loadBooksReport } from '../src/reports/books';
import { buildPdf } from '../src/reports/pdf';
import { buildXlsx, excelDate } from '../src/reports/xlsx';
import { ddmmyyyy } from '../src/reports/doc';
import * as kanks from '../src/db/kanks';
import { buildKanksDoc, buildKanksSheets, defaultKanksOptions, loadKanksReport } from '../src/reports/kanks';

const AED = (n: number) => n * 100;
const at = (d: string) => new Date(`${d}T12:00:00`).toISOString();
let shop = '';
let shopPerse = '';
let restaurant = '';
let qs = '';
let john = '';

beforeAll(async () => {
  await initDb();
  await repo.setupBank({ name: 'Main', amount: AED(10000) });
  shop = await repo.createBook('Shop');
  shopPerse = (await repo.getBook(shop))!.pettyId;
  restaurant = (await repo.addSubcategory('cat_food', 'Restaurant')).id;
  qs = await parties.ensureParty('firm', 'QS');
  john = await parties.ensureParty('person', 'John');
  const book = { kind: 'book' as const, id: shop };
  await repo.addEntry({ ...book, type: 'in', amount: AED(1000), categoryId: 'cat_in_sales', at: at('2026-10-20') });
  await repo.addEntry({ ...book, type: 'in', amount: AED(500), categoryId: 'cat_in_sales', at: at('2026-11-02') });
  await repo.addEntry({ ...book, type: 'out', amount: AED(100), categoryId: 'cat_food', subcategoryId: restaurant, firmId: qs, personId: john, note: 'lunch', at: at('2026-11-03') });
  await repo.addEntry({ ...book, type: 'out', amount: AED(80), categoryId: 'cat_fuel', at: at('2026-11-04') });
  // The book funds its Perse with 200, and 50 is spent from the Perse
  await repo.addEntry({ kind: 'petty', id: shopPerse, type: 'in', amount: AED(200), categoryId: null, fromMain: true, at: at('2026-11-05') });
  await repo.addEntry({ kind: 'petty', id: shopPerse, type: 'out', amount: AED(50), categoryId: 'cat_food', at: at('2026-11-06') });
});

const nov = { from: new Date('2026-11-01T00:00:00').toISOString(), to: new Date('2026-12-01T00:00:00').toISOString() };

test('one book, no filters: true balance from the opening balance', async () => {
  const d = await loadBooksReport(defaultBooksOptions({ scope: 'pick', picked: [{ kind: 'book', id: shop }], ...nov }), 'AED');
  const L = booksLayout(d);
  expect([L.categoryColumn, L.partyTitle, L.balanceTitle, L.groupBy]).toEqual(['both', 'Firm / Person', 'Balance', 'none']);
  expect(d.opening).toBe(AED(1000));
  // Only the book is in the report, so its "Perse" funding line is a real cash out and stays
  expect(d.entries.map(e => e.amount / 100)).toEqual([500, 100, 80, 200]);
  const doc = buildBooksDoc(d);
  const t = doc.tables[doc.tables.length - 1];
  expect(t.columns.map(c => c.title)).toEqual(['Sl', 'Date', 'Category › Sub-category', 'Firm / Person', 'Cash in', 'Cash out', 'Balance']);
  expect(t.rows[0][2].text).toBe('Opening balance');
  expect(t.rows[2].map(c => c.text)).toEqual(['2', ddmmyyyy(at('2026-11-03')), 'Food › Restaurant', 'QS · John', '', '100.00', '1,400.00']);
  expect(t.rows[2][3].sub).toBe('lunch');
  expect(doc.stats!.map(s => s.value)).toEqual(['1,000.00', '500.00', '380.00', '1,120.00']);
});

test('book and its Perse together: the transfer is left out and rows are grouped by ledger', async () => {
  const d = await loadBooksReport(defaultBooksOptions(nov), 'AED');
  expect(d.transfersLeftOut).toBe(2);
  expect(d.entries.map(e => e.amount / 100)).toEqual([500, 100, 80, 50]);
  const doc = buildBooksDoc(d);
  expect(booksLayout(d).groupBy).toBe('ledger');
  expect(doc.tables.filter(t => t.heading?.startsWith('Shop')).length).toBe(2);
  expect(doc.tables[0].heading).toBe('By category');
  const withTransfers = await loadBooksReport(defaultBooksOptions({ ...nov, includeTransfers: true }), 'AED');
  expect(withTransfers.entries.length).toBe(6);
});

test('columns drop away when exactly one category / sub-category / firm is picked', async () => {
  const one = await loadBooksReport(defaultBooksOptions({ ...nov, categoryIds: ['cat_food'] }), 'AED');
  expect(booksLayout(one).categoryColumn).toBe('sub');
  expect(booksLayout(one).balanceTitle).toBe('Running total');
  expect(one.entries.map(e => e.amount / 100)).toEqual([100, 50]);

  const sub = await loadBooksReport(defaultBooksOptions({ ...nov, categoryIds: ['cat_food'], subcategoryIds: [restaurant] }), 'AED');
  expect(booksLayout(sub).categoryColumn).toBeNull();
  expect(sub.entries.map(e => e.amount / 100)).toEqual([100]);
  const t = buildBooksDoc(sub).tables.pop()!;
  expect(t.columns.map(c => c.title)).toEqual(['Sl', 'Date', 'Firm / Person', 'Cash in', 'Cash out', 'Running total']);

  const firm = await loadBooksReport(defaultBooksOptions({ ...nov, firmIds: [qs] }), 'AED');
  expect(booksLayout(firm).partyTitle).toBe('Person');
  const both = await loadBooksReport(defaultBooksOptions({ ...nov, firmIds: [qs], personIds: [john] }), 'AED');
  expect(booksLayout(both).partyTitle).toBe('Note');
  const two = await loadBooksReport(defaultBooksOptions({ ...nov, categoryIds: ['cat_food', 'cat_fuel'] }), 'AED');
  expect(booksLayout(two).categoryColumn).toBe('both');
});

test('PDF and Excel files are produced', async () => {
  const d = await loadBooksReport(defaultBooksOptions(nov), 'AED');
  const pdf = await buildPdf(buildBooksDoc(d));
  expect(String.fromCharCode(...pdf.slice(0, 5))).toBe('%PDF-');

  const files = unzipSync(buildXlsx(buildBooksSheets(d)));
  expect(Object.keys(files)).toEqual(
    expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet3.xml']),
  );
  const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml']);
  expect(sheet1).toContain('Restaurant');
  expect(sheet1).toContain(`<v>${excelDate(new Date(at('2026-11-03')))}</v>`);
  expect(sheet1).toContain('<v>100</v>');
  expect(strFromU8(files['xl/workbook.xml'])).toContain('name="Totals"');
  expect(excelDate(new Date(2026, 10, 30))).toBe(46356);
});

test('multi-line notes keep their lines in the PDF and in Excel', async () => {
  const d = await loadBooksReport(defaultBooksOptions(nov), 'AED');
  const e = d.entries.find(x => x.note === 'lunch')!;
  const withLines = { ...d, entries: d.entries.map(x => (x === e ? { ...x, note: 'lunch with team\nreceipt in drawer' } : x)) };
  const doc = buildBooksDoc(withLines);
  const text = JSON.stringify(doc);
  expect(text).toContain('lunch with team\\nreceipt in drawer');
  const pdf = await buildPdf(doc);
  expect(String.fromCharCode(...pdf.slice(0, 5))).toBe('%PDF-');

  const files = unzipSync(buildXlsx(buildBooksSheets(withLines)));
  const styles = strFromU8(files['xl/styles.xml']);
  expect(styles).toContain('wrapText="1"');
  const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml']);
  expect(sheet1).toMatch(/s="7" t="inlineStr"><is><t xml:space="preserve">lunch with team\nreceipt in drawer</);
});

test('Kanks: summary, person statement with brought forward, Excel sheets', async () => {
  const loan = (amount: number, d: string, dueAt?: string) =>
    kanks.addKankTxn({ personName: 'B', kind: 'loan', dir: 'lent', amount: AED(amount), at: at(d), dueAt });
  const q = await loan(100, '2026-10-01');
  const r = await loan(100, '2026-10-05');
  const t = await loan(300, '2026-10-09', at('2026-11-09'));
  const b = q.personId;
  await kanks.markKankLoanPaid(q.id, at('2026-10-10'));
  await kanks.addKankTxn({
    personId: b, kind: 'payment', dir: 'lent', amount: AED(200), at: at('2026-11-12'), note: 'cash',
    allocations: [{ loanId: r.id, amount: AED(100) }, { loanId: t.id, amount: AED(100) }],
  });
  await kanks.addKankTxn({ personName: 'C', kind: 'loan', dir: 'borrowed', amount: AED(50), at: at('2026-11-01') });

  const sum = await loadKanksReport(defaultKanksOptions(), 'AED');
  const sdoc = buildKanksDoc(sum);
  expect(sdoc.stats!.map(x => x.value)).toEqual(['200.00', '50.00', '150.00']);
  const st = sdoc.tables[0];
  expect(st.columns.map(c => c.title)).toEqual(['Sl', 'Person', 'Given', 'Received back', 'To get', 'Taken', 'Paid back', 'To give']);
  const rowB = st.rows.find(x => x[1].text === 'B')!;
  expect(rowB.map(c => c.text).slice(2, 5)).toEqual(['500.00', '300.00', '200.00']);
  expect(rowB[1].sub).toBe('Overdue');

  const one = await loadKanksReport(defaultKanksOptions({ kind: 'person', personIds: [b], from: new Date('2026-11-01T00:00:00').toISOString() }), 'AED');
  const pdoc = buildKanksDoc(one);
  expect(pdoc.title).toBe('B: Kanks statement');
  const acc = pdoc.tables[0];
  expect(acc.rows.map(x => x[2].text)).toEqual(['Brought forward', `Payment for ${ddmmyyyy(at('2026-10-05'))} loan 100.00, ${ddmmyyyy(at('2026-10-09'))} loan 100.00`]);
  expect(acc.rows.map(x => x[5].text)).toEqual(['400.00', '200.00']);
  const open = pdoc.tables[1];
  expect(open.rows.map(x => [x[1].text, x[4].text, x[6].text])).toEqual([[ddmmyyyy(at('2026-10-09')), '200.00', 'Overdue']]);

  const sheets = buildKanksSheets(await loadKanksReport(defaultKanksOptions({ kind: 'full', includeSettled: true }), 'AED'));
  expect(sheets.map(x => x.name)).toEqual(['Summary', 'Loans', 'Payments']);
  expect(sheets[1].rows.length).toBe(1 + 4);
  expect(sheets[2].rows.length).toBe(1 + 2);
  expect(String.fromCharCode(...(await buildPdf(pdoc)).slice(0, 5))).toBe('%PDF-');
});
