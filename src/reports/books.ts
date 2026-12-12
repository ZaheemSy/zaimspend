/**
 * Books & Perse report (see EXPORT_PLAN.md §1).
 * loadBooksReport() reads the data; buildBooksDoc() / buildBooksSheets() are pure and tested.
 */
import { query } from '../db/database';
import { Entry, ENTRY_COLUMNS, ENTRY_JOINS, LedgerInfo, LedgerRef, listLedgers, toEntry } from '../db/repo';
import { cell, DocCell, DocColumn, DocTable, ddmmyyyy, money, moneyOrBlank, ReportDoc } from './doc';
import { XCell, XSheet, xMoney } from './xlsx';
import { currencySign } from '../utils/money';

export type GroupBy = 'auto' | 'none' | 'ledger' | 'category' | 'firm' | 'person';

export interface BooksReportOptions {
  /** all = every book and every Perse (independent and book Perse). */
  scope: 'all' | 'books' | 'petty' | 'pick';
  picked: LedgerRef[];
  /** ISO, inclusive. null = from the start. */
  from: string | null;
  /** ISO, exclusive. null = up to now. */
  to: string | null;
  type: 'both' | 'in' | 'out';
  categoryIds: string[];
  subcategoryIds: string[];
  firmIds: string[];
  personIds: string[];
  search: string;
  groupBy: GroupBy;
  summary: boolean;
  /** Money moved between two ledgers that are both in the report (e.g. a book funding its Perse). Off = left out. */
  includeTransfers: boolean;
}

export const defaultBooksOptions = (over: Partial<BooksReportOptions> = {}): BooksReportOptions => ({
  scope: 'all',
  picked: [],
  from: null,
  to: null,
  type: 'both',
  categoryIds: [],
  subcategoryIds: [],
  firmIds: [],
  personIds: [],
  search: '',
  groupBy: 'auto',
  summary: true,
  includeTransfers: false,
  ...over,
});

export interface ReportEntry extends Entry {
  ledgerName: string;
}

export interface BooksReportData {
  opts: BooksReportOptions;
  currency: string;
  ledgers: LedgerInfo[];
  entries: ReportEntry[];
  /** Balance before `from` (only used when the report shows a true balance). */
  opening: number;
  /** Names for the filter lines. */
  names: { categories: Record<string, string>; subcategories: Record<string, string>; firms: Record<string, string>; people: Record<string, string> };
  /** Some transfers between included ledgers were left out. */
  transfersLeftOut: number;
  /** Parent category of each picked sub-category. */
  subParent: Record<string, string>;
}

const key = (r: LedgerRef) => `${r.kind}:${r.id}`;

export function ledgersInScope(all: LedgerInfo[], o: BooksReportOptions): LedgerInfo[] {
  if (o.scope === 'books') return all.filter(l => l.kind === 'book');
  if (o.scope === 'petty') return all.filter(l => l.kind === 'petty');
  if (o.scope === 'pick') {
    const want = new Set(o.picked.map(key));
    return all.filter(l => want.has(key(l)));
  }
  return all;
}

/** True balance (opening balance + running balance) only for one book / Perse with no filters. */
export function isBalanceMode(o: BooksReportOptions, ledgerCount: number): boolean {
  return (
    ledgerCount === 1 &&
    o.type === 'both' &&
    !o.categoryIds.length &&
    !o.subcategoryIds.length &&
    !o.firmIds.length &&
    !o.personIds.length &&
    !o.search.trim()
  );
}

const inList = (n: number) => `(${new Array(n).fill('?').join(', ')})`;

export async function loadBooksReport(opts: BooksReportOptions, currency: string): Promise<BooksReportData> {
  const ledgers = ledgersInScope(await listLedgers(), opts);
  const names = await loadNames();
  const subParent = await subcategoryParents(opts.subcategoryIds);
  const empty = { opts, currency, ledgers, entries: [], opening: 0, names, transfersLeftOut: 0, subParent };
  if (!ledgers.length) return empty;

  const lkeys = ledgers.map(key);
  const where: string[] = [`(e.ledger_kind || ':' || e.ledger_id) IN ${inList(lkeys.length)}`];
  const params: any[] = [...lkeys];
  if (opts.from) {
    where.push('e.at >= ?');
    params.push(opts.from);
  }
  if (opts.to) {
    where.push('e.at < ?');
    params.push(opts.to);
  }
  if (opts.type !== 'both') {
    where.push('e.type = ?');
    params.push(opts.type);
  }
  if (opts.categoryIds.length || opts.subcategoryIds.length) {
    // A category with some of its sub-categories picked means: only those sub-categories.
    const subsByCat = subParent;
    const cats = new Set([...opts.categoryIds, ...Object.values(subsByCat)]);
    const parts: string[] = [];
    for (const c of cats) {
      const subs = opts.subcategoryIds.filter(s => subsByCat[s] === c);
      if (subs.length) {
        parts.push(`e.subcategory_id IN ${inList(subs.length)}`);
        params.push(...subs);
      } else {
        parts.push('e.category_id = ?');
        params.push(c);
      }
    }
    where.push(`(${parts.join(' OR ')})`);
  }
  if (opts.firmIds.length) {
    where.push(`e.firm_id IN ${inList(opts.firmIds.length)}`);
    params.push(...opts.firmIds);
  }
  if (opts.personIds.length) {
    where.push(`e.person_id IN ${inList(opts.personIds.length)}`);
    params.push(...opts.personIds);
  }
  const q = opts.search.trim().toLowerCase();
  if (q) {
    where.push("(lower(COALESCE(e.note, '')) LIKE ? OR lower(COALESCE(f.name, '')) LIKE ? OR lower(COALESCE(pe.name, '')) LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const transfer = `(e.link_id IS NOT NULL AND EXISTS (SELECT 1 FROM entries x WHERE x.id = e.link_id AND (x.ledger_kind || ':' || x.ledger_id) IN ${inList(
    lkeys.length,
  )}))`;
  let transfersLeftOut = 0;
  if (!opts.includeTransfers) {
    const r = await query(
      `SELECT COUNT(*) AS n FROM entries e ${ENTRY_JOINS} WHERE ${where.join(' AND ')} AND ${transfer}`,
      [...params, ...lkeys],
    );
    transfersLeftOut = Number(r[0]?.n ?? 0);
    where.push(`NOT ${transfer}`);
    params.push(...lkeys);
  }

  const rows = await query(
    `SELECT ${ENTRY_COLUMNS}, COALESCE(b.name, p.name) AS ledger_name, bp.name AS book_of_petty
     FROM entries e ${ENTRY_JOINS}
     LEFT JOIN books b ON e.ledger_kind = 'book' AND b.id = e.ledger_id
     LEFT JOIN petty_wallets p ON e.ledger_kind = 'petty' AND p.id = e.ledger_id
     LEFT JOIN books bp ON bp.id = p.book_id
     WHERE ${where.join(' AND ')}
     ORDER BY e.at, e.created_at`,
    params,
  );
  const byKey = new Map(ledgers.map(l => [key(l), l.name]));
  const entries = rows.map(r => ({ ...toEntry(r), ledgerName: byKey.get(`${r.ledger_kind}:${r.ledger_id}`) ?? r.ledger_name ?? '' }));

  let opening = 0;
  if (opts.from && isBalanceMode(opts, ledgers.length)) {
    const l = ledgers[0];
    const r = await query(
      `SELECT COALESCE(SUM(CASE type WHEN 'in' THEN amount ELSE -amount END), 0) AS b
       FROM entries WHERE ledger_kind = ? AND ledger_id = ? AND at < ?`,
      [l.kind, l.id, opts.from],
    );
    opening = Number(r[0]?.b ?? 0);
  }
  return { opts, currency, ledgers, entries, opening, names, transfersLeftOut, subParent };
}

async function subcategoryParents(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const rows = await query(`SELECT id, category_id FROM subcategories WHERE id IN ${inList(ids.length)}`, ids);
  return Object.fromEntries(rows.map(r => [r.id, r.category_id]));
}

async function loadNames(): Promise<BooksReportData['names']> {
  const map = (rows: any[]) => Object.fromEntries(rows.map(r => [r.id, r.name]));
  return {
    categories: map(await query('SELECT id, name FROM categories')),
    subcategories: map(await query('SELECT id, name FROM subcategories')),
    firms: map(await query('SELECT id, name FROM firms')),
    people: map(await query('SELECT id, name FROM kank_people')),
  };
}

// ---------------------------------------------------------------- layout rules

export interface BooksLayout {
  /** 'both' = "Category › Sub-category", 'sub' = "Sub-category", null = hidden (one sub-category picked). */
  categoryColumn: 'both' | 'sub' | null;
  /** Title of the firm / person column, or null when hidden. */
  partyTitle: string | null;
  showFirm: boolean;
  showPerson: boolean;
  balanceMode: boolean;
  balanceTitle: 'Balance' | 'Running total';
  groupBy: Exclude<GroupBy, 'auto'>;
}

export function booksLayout(d: BooksReportData): BooksLayout {
  const o = d.opts;
  const cats = new Set([...o.categoryIds, ...o.subcategoryIds.map(s => d.subParent[s]).filter(Boolean)]);
  const oneCat = cats.size === 1;
  const oneSub = o.subcategoryIds.length === 1;
  const showFirm = o.firmIds.length !== 1;
  const showPerson = o.personIds.length !== 1;
  const anyNote = d.entries.some(e => !!e.note);
  const partyTitle =
    showFirm && showPerson ? 'Firm / Person' : showFirm ? 'Firm' : showPerson ? 'Person' : anyNote ? 'Note' : null;
  const groupBy = o.groupBy === 'auto' ? (d.ledgers.length > 1 ? 'ledger' : 'none') : o.groupBy;
  const balanceMode = isBalanceMode(o, d.ledgers.length) && (groupBy === 'none' || groupBy === 'ledger');
  return {
    categoryColumn: !oneCat ? 'both' : !oneSub ? 'sub' : null,
    partyTitle,
    showFirm,
    showPerson,
    balanceMode,
    balanceTitle: balanceMode ? 'Balance' : 'Running total',
    groupBy,
  };
}

const signedAmount = (e: Entry) => (e.type === 'in' ? e.amount : -e.amount);

function groupName(e: ReportEntry, g: BooksLayout['groupBy']): string {
  switch (g) {
    case 'ledger':
      return e.ledgerName || 'Unknown';
    case 'category':
      return e.categoryName ?? 'No category';
    case 'firm':
      return e.firmName ?? 'No firm';
    case 'person':
      return e.personName ?? 'No person';
    default:
      return '';
  }
}

function groups(d: BooksReportData, g: BooksLayout['groupBy']): { name: string; entries: ReportEntry[] }[] {
  if (g === 'none') return [{ name: '', entries: d.entries }];
  const map = new Map<string, ReportEntry[]>();
  for (const e of d.entries) {
    const n = groupName(e, g);
    if (!map.has(n)) map.set(n, []);
    map.get(n)!.push(e);
  }
  let names = [...map.keys()];
  if (g === 'ledger') {
    const order = d.ledgers.map(l => l.name);
    names.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  } else {
    names = names.sort((a, b) => a.localeCompare(b));
  }
  return names.map(name => ({ name, entries: map.get(name)! }));
}

// ---------------------------------------------------------------- filter lines

export function periodText(o: BooksReportOptions): string {
  if (!o.from && !o.to) return 'All time';
  const end = o.to ? ddmmyyyy(new Date(new Date(o.to).getTime() - 1)) : ddmmyyyy(new Date());
  return `${o.from ? ddmmyyyy(o.from) : 'Start'} to ${end}`;
}

export function filterLines(d: BooksReportData): string[] {
  const o = d.opts;
  const n = d.names;
  const list = (ids: string[], m: Record<string, string>) => ids.map(id => m[id] ?? '?').join(', ');
  const lines = [`Period: ${periodText(o)}`];
  const scope =
    o.scope === 'all'
      ? 'All books and wallets'
      : o.scope === 'books'
      ? 'All books'
      : o.scope === 'petty'
      ? 'All wallets'
      : d.ledgers.map(l => l.name).join(', ');
  lines.push(`Books / wallets: ${scope || 'none'}`);
  if (o.type !== 'both') lines.push(`Type: ${o.type === 'in' ? 'Cash in' : 'Cash out'} only`);
  if (o.categoryIds.length) lines.push(`Category: ${list(o.categoryIds, n.categories)}`);
  if (o.subcategoryIds.length) lines.push(`Sub-category: ${list(o.subcategoryIds, n.subcategories)}`);
  if (o.firmIds.length) lines.push(`Firm: ${list(o.firmIds, n.firms)}`);
  if (o.personIds.length) lines.push(`Person: ${list(o.personIds, n.people)}`);
  if (o.search.trim()) lines.push(`Search: "${o.search.trim()}"`);
  lines.push(`Amounts in ${currencySign(d.currency)}`);
  if (d.transfersLeftOut) {
    lines.push('Money moved between the books / wallets in this report (e.g. a book funding its wallet) is left out, so it is not counted twice.');
  }
  return lines;
}

export function reportTitle(d: BooksReportData): string {
  const o = d.opts;
  if (o.scope === 'pick' && d.ledgers.length === 1) return `${d.ledgers[0].name}: report`;
  if (o.firmIds.length === 1 && !o.personIds.length) return `${d.names.firms[o.firmIds[0]] ?? 'Firm'}: report`;
  if (o.personIds.length === 1 && !o.firmIds.length) return `${d.names.people[o.personIds[0]] ?? 'Person'}: report`;
  return 'Books & wallets report';
}

// ---------------------------------------------------------------- PDF

export function buildBooksDoc(d: BooksReportData): ReportDoc {
  const L = booksLayout(d);
  const columns: DocColumn[] = [
    { title: 'Sl', width: 4, align: 'right' },
    { title: 'Date', width: 10 },
  ];
  if (L.categoryColumn) columns.push({ title: L.categoryColumn === 'both' ? 'Category › Sub-category' : 'Sub-category', width: 22 });
  if (L.partyTitle) columns.push({ title: L.partyTitle, width: 22 });
  columns.push(
    { title: 'Cash in', width: 12, align: 'right' },
    { title: 'Cash out', width: 12, align: 'right' },
    { title: L.balanceTitle, width: 13, align: 'right' },
  );
  const textCols = columns.length - 5; // between Date and Cash in

  const rowFor = (e: ReportEntry, sl: number, run: number, showLedger: boolean): DocCell[] => {
    const cells: DocCell[] = [cell(sl, { tone: 'muted' }), cell(ddmmyyyy(e.at))];
    if (L.categoryColumn === 'both') {
      cells.push(cell(e.categoryName ? `${e.categoryName}${e.subcategoryName ? ` › ${e.subcategoryName}` : ''}` : 'No category'));
    } else if (L.categoryColumn === 'sub') {
      cells.push(cell(e.subcategoryName ?? '—', { tone: e.subcategoryName ? undefined : 'muted' }));
    }
    if (L.partyTitle) {
      const parts = [L.showFirm ? e.firmName : null, L.showPerson ? e.personName : null].filter(Boolean) as string[];
      const sub = [showLedger ? e.ledgerName : null, e.note].filter(Boolean).join(' · ');
      if (L.partyTitle === 'Note') cells.push(cell(e.note ?? ''));
      else if (parts.length) cells.push(cell(parts.join(' · '), { sub: sub || undefined }));
      else cells.push(cell(sub, { tone: 'muted' }));
    }
    cells.push(
      cell(e.type === 'in' ? money(e.amount) : '', { tone: 'in' }),
      cell(e.type === 'out' ? money(e.amount) : '', { tone: 'out' }),
      cell(money(run), { tone: run < 0 ? 'out' : undefined }),
    );
    return cells;
  };
  const blankText = () => new Array(textCols).fill(0).map(() => cell(''));

  const tables: DocTable[] = [];
  const totalIn = d.entries.filter(e => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const totalOut = d.entries.filter(e => e.type === 'out').reduce((a, e) => a + e.amount, 0);

  // Summary
  const stats = L.balanceMode
    ? [
        { label: 'Opening balance', value: money(d.opening) },
        { label: 'Cash in', value: money(totalIn), tone: 'in' as const },
        { label: 'Cash out', value: money(totalOut), tone: 'out' as const },
        { label: 'Closing balance', value: money(d.opening + totalIn - totalOut) },
      ]
    : [
        { label: 'Cash in', value: money(totalIn), tone: 'in' as const },
        { label: 'Cash out', value: money(totalOut), tone: 'out' as const },
        { label: 'Net', value: money(totalIn - totalOut), tone: totalIn - totalOut < 0 ? ('out' as const) : undefined },
        { label: 'Entries', value: String(d.entries.length) },
      ];
  if (d.opts.summary && d.entries.length && L.categoryColumn) {
    tables.push(breakdownTable(d, L.categoryColumn));
  }

  // Entries
  let sl = 0;
  const showLedgerInRow = d.ledgers.length > 1 && L.groupBy !== 'ledger';
  for (const g of groups(d, L.groupBy)) {
    let run = L.balanceMode ? d.opening : 0;
    const rows: DocCell[][] = [];
    if (L.balanceMode && d.opts.from) {
      const t = blankText();
      if (t.length) t[0] = cell('Opening balance', { tone: 'muted' });
      rows.push([cell(''), cell(ddmmyyyy(d.opts.from), { tone: 'muted' }), ...t, cell(''), cell(''), cell(money(run))]);
    }
    let gin = 0;
    let gout = 0;
    for (const e of g.entries) {
      run += signedAmount(e);
      if (e.type === 'in') gin += e.amount;
      else gout += e.amount;
      rows.push(rowFor(e, ++sl, run, showLedgerInRow));
    }
    tables.push({
      heading: g.name ? `${g.name}  (${g.entries.length})` : 'Entries',
      columns,
      rows,
      total: [cell(''), cell('Total'), ...blankText(), cell(money(gin)), cell(money(gout)), cell(money(run))],
    });
  }

  return {
    title: reportTitle(d),
    info: filterLines(d),
    generatedAt: new Date(),
    stats,
    tables: d.entries.length ? tables : [],
    emptyText: 'No entries match these options.',
  };
}

function breakdownTable(d: BooksReportData, mode: 'both' | 'sub'): DocTable {
  type Row = { in: number; out: number; subs: Map<string, { in: number; out: number }> };
  const by = new Map<string, Row>();
  for (const e of d.entries) {
    const top = mode === 'both' ? e.categoryName ?? 'No category' : e.subcategoryName ?? 'No sub-category';
    if (!by.has(top)) by.set(top, { in: 0, out: 0, subs: new Map() });
    const r = by.get(top)!;
    if (e.type === 'in') r.in += e.amount;
    else r.out += e.amount;
    if (mode === 'both' && e.categoryName && e.subcategoryName) {
      if (!r.subs.has(e.subcategoryName)) r.subs.set(e.subcategoryName, { in: 0, out: 0 });
      const s = r.subs.get(e.subcategoryName)!;
      if (e.type === 'in') s.in += e.amount;
      else s.out += e.amount;
    }
  }
  const rows: DocCell[][] = [];
  const sorted = [...by.entries()].sort((a, b) => b[1].in + b[1].out - (a[1].in + a[1].out));
  for (const [name, r] of sorted) {
    rows.push([cell(name, { bold: true }), cell(moneyOrBlank(r.in), { tone: 'in' }), cell(moneyOrBlank(r.out), { tone: 'out' })]);
    const subs = [...r.subs.entries()].sort((a, b) => b[1].in + b[1].out - (a[1].in + a[1].out));
    for (const [sn, s] of subs) {
      rows.push([cell(`   › ${sn}`, { tone: 'muted' }), cell(moneyOrBlank(s.in), { tone: 'muted' }), cell(moneyOrBlank(s.out), { tone: 'muted' })]);
    }
  }
  const tin = sorted.reduce((a, [, r]) => a + r.in, 0);
  const tout = sorted.reduce((a, [, r]) => a + r.out, 0);
  return {
    heading: mode === 'both' ? 'By category' : 'By sub-category',
    columns: [
      { title: mode === 'both' ? 'Category' : 'Sub-category', width: 50 },
      { title: 'Cash in', width: 20, align: 'right' },
      { title: 'Cash out', width: 20, align: 'right' },
    ],
    rows,
    total: [cell('Total'), cell(money(tin)), cell(money(tout))],
  };
}

// ---------------------------------------------------------------- Excel

const time = (iso: string) => {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};

function linkedText(e: Entry): string {
  if (e.ledgerKind === 'petty' && e.source === 'bank') return e.type === 'in' ? 'From book' : 'To book';
  if (e.ledgerKind === 'petty' && e.source === 'other' && e.type === 'out') return 'Cash removed';
  if (e.ledgerKind === 'book' && e.linkId) return e.type === 'in' ? 'From wallet' : 'To wallet';
  return '';
}

export function buildBooksSheets(d: BooksReportData): XSheet[] {
  const entries: XSheet = {
    name: 'Entries',
    widths: [6, 12, 7, 22, 8, 10, 18, 18, 20, 18, 30, 13, 13, 18],
    rows: [
      ['Sl', 'Date', 'Time', 'Book / Wallet', 'Kind', 'Type', 'Category', 'Sub-category', 'Firm', 'Person', 'Note', 'Cash in', 'Cash out', 'Linked'],
      ...d.entries.map((e, i): (XCell | string | number | Date | null)[] => [
        { v: i + 1, s: 'int' },
        new Date(e.at),
        time(e.at),
        e.ledgerName,
        e.ledgerKind === 'book' ? 'Book' : 'Wallet',
        e.type === 'in' ? 'Cash in' : 'Cash out',
        e.categoryName ?? '',
        e.subcategoryName ?? '',
        e.firmName ?? '',
        e.personName ?? '',
        { v: e.note ?? '', s: e.note?.includes('\n') ? 'wrap' : 'text' },
        xMoney(e.type === 'in' ? e.amount : 0),
        xMoney(e.type === 'out' ? e.amount : 0),
        linkedText(e),
      ]),
    ],
  };

  const totals: XSheet = { name: 'Totals', noHeader: true, widths: [26, 22, 14, 14, 14, 9], rows: [] };
  const head = (title: string, cols: string[]) => {
    totals.rows.push([{ v: title, s: 'bold' }]);
    totals.rows.push(cols.map(c => ({ v: c, s: 'head' as const })));
  };
  const sumBy = (fn: (e: ReportEntry) => string) => {
    const m = new Map<string, { in: number; out: number; n: number }>();
    for (const e of d.entries) {
      const k = fn(e);
      if (!m.has(k)) m.set(k, { in: 0, out: 0, n: 0 });
      const r = m.get(k)!;
      if (e.type === 'in') r.in += e.amount;
      else r.out += e.amount;
      r.n++;
    }
    return [...m.entries()].sort((a, b) => b[1].out + b[1].in - (a[1].out + a[1].in));
  };
  const line = (a: string, b: string, r: { in: number; out: number; n: number }) => [
    a,
    b,
    xMoney(r.in, true),
    xMoney(r.out, true),
    xMoney(r.in - r.out, true),
    { v: r.n, s: 'int' as const },
  ];
  const all = d.entries.reduce(
    (a, e) => ({ in: a.in + (e.type === 'in' ? e.amount : 0), out: a.out + (e.type === 'out' ? e.amount : 0), n: a.n + 1 }),
    { in: 0, out: 0, n: 0 },
  );
  head('Overall', ['', '', 'Cash in', 'Cash out', 'Net', 'Entries']);
  totals.rows.push(line('All entries', '', all));
  totals.rows.push([]);
  head('By category', ['Category', 'Sub-category', 'Cash in', 'Cash out', 'Net', 'Entries']);
  for (const [k, r] of sumBy(e => `${e.categoryName ?? 'No category'}\u0000${e.subcategoryName ?? ''}`)) {
    const [c, s] = k.split('\u0000');
    totals.rows.push(line(c, s, r));
  }
  totals.rows.push([]);
  head('By firm', ['Firm', '', 'Cash in', 'Cash out', 'Net', 'Entries']);
  for (const [k, r] of sumBy(e => e.firmName ?? 'No firm')) totals.rows.push(line(k, '', r));
  totals.rows.push([]);
  head('By person', ['Person', '', 'Cash in', 'Cash out', 'Net', 'Entries']);
  for (const [k, r] of sumBy(e => e.personName ?? 'No person')) totals.rows.push(line(k, '', r));

  const filters: XSheet = {
    name: 'Filters',
    noHeader: true,
    widths: [18, 80],
    rows: [
      [{ v: 'Report', s: 'bold' }, reportTitle(d)],
      [{ v: 'Generated', s: 'bold' }, new Date()],
      ...filterLines(d).map(l => {
        const i = l.indexOf(': ');
        return i > 0 && i < 20 ? [{ v: l.slice(0, i), s: 'bold' as const }, l.slice(i + 2)] : [{ v: 'Note', s: 'bold' as const }, l];
      }),
    ],
  };
  return [entries, totals, filters];
}
