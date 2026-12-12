/**
 * Kanks reports (see EXPORT_PLAN.md §2): summary, person statement, full detail.
 * The "oldest first" rule is not re-implemented here: paid / left / applied come from db/kanks.ts.
 */
import { getKankPerson, KankDir, KankLoanView, KankPaymentView, KankPersonDetail, listKankPeople } from '../db/kanks';
import { cell, DocCell, DocStat, DocTable, ddmmyyyy, money, moneyOrBlank, ReportDoc } from './doc';
import { XSheet, xMoney } from './xlsx';
import { currencySign } from '../utils/money';

export type KanksReportKind = 'summary' | 'person' | 'full';

export interface KanksReportOptions {
  kind: KanksReportKind;
  /** Empty = everyone (for 'person' exactly one id). */
  personIds: string[];
  side: 'both' | KankDir;
  includeSettled: boolean;
  overdueOnly: boolean;
  /** Statement lines only: earlier lines become one "Brought forward" row, later ones are left out. */
  from: string | null;
  to: string | null;
}

export const defaultKanksOptions = (over: Partial<KanksReportOptions> = {}): KanksReportOptions => ({
  kind: 'summary',
  personIds: [],
  side: 'both',
  includeSettled: false,
  overdueOnly: false,
  from: null,
  to: null,
  ...over,
});

export interface KanksReportData {
  opts: KanksReportOptions;
  currency: string;
  people: KankPersonDetail[];
  overdue: Record<string, boolean>;
}

const SIDE = {
  lent: { heading: 'owes you', loan: 'Given', back: 'Received back', left: 'To get' },
  borrowed: { heading: 'you owe', loan: 'Taken', back: 'Paid back', left: 'To give' },
} as const;

const sides = (o: KanksReportOptions): KankDir[] => (o.side === 'both' ? ['lent', 'borrowed'] : [o.side]);

/** Balance still open on the chosen side(s). */
const openOn = (p: KankPersonDetail, o: KanksReportOptions) => sides(o).some(s => p[s].balance > 0);
const hasAny = (p: KankPersonDetail, o: KanksReportOptions) => sides(o).some(s => p[s].loans.length || p[s].payments.length);

export async function loadKanksReport(opts: KanksReportOptions, currency: string): Promise<KanksReportData> {
  const summaries = await listKankPeople();
  const want = new Set(opts.personIds);
  const overdue: Record<string, boolean> = {};
  const people: KankPersonDetail[] = [];
  for (const s of summaries) {
    if (want.size && !want.has(s.id)) continue;
    if (!want.size && s.count === 0) continue; // only people with Kanks entries
    const d = await getKankPerson(s.id);
    if (!d) continue;
    overdue[s.id] = sides(opts).some(side => d[side].loans.some(l => l.overdue));
    if (!hasAny(d, opts)) continue;
    if (!opts.includeSettled && !openOn(d, opts) && !want.size) continue;
    if (opts.overdueOnly && !overdue[s.id]) continue;
    people.push(d);
  }
  return { opts, currency, people, overdue };
}

// ---------------------------------------------------------------- PDF

function infoLines(d: KanksReportData): string[] {
  const o = d.opts;
  const lines = [`As of ${ddmmyyyy(new Date())}`];
  if (o.side !== 'both') lines.push(o.side === 'lent' ? 'Only money to get (lent)' : 'Only money to give (borrowed)');
  if (o.kind !== 'summary' && (o.from || o.to)) {
    const end = o.to ? ddmmyyyy(new Date(new Date(o.to).getTime() - 1)) : ddmmyyyy(new Date());
    lines.push(`Statement period: ${o.from ? ddmmyyyy(o.from) : 'Start'} to ${end}`);
  }
  if (o.overdueOnly) lines.push('Only people with overdue loans');
  if (o.includeSettled) lines.push('Settled loans included');
  lines.push(`Amounts in ${currencySign(d.currency)}`);
  return lines;
}

function totalsFor(d: KanksReportData) {
  const t = { lentLoaned: 0, lentPaid: 0, toGet: 0, borLoaned: 0, borPaid: 0, toGive: 0 };
  for (const p of d.people) {
    t.lentLoaned += p.lent.loaned;
    t.lentPaid += p.lent.paid;
    t.toGet += Math.max(0, p.lent.balance);
    t.borLoaned += p.borrowed.loaned;
    t.borPaid += p.borrowed.paid;
    t.toGive += Math.max(0, p.borrowed.balance);
  }
  return t;
}

function stats(d: KanksReportData): DocStat[] {
  const t = totalsFor(d);
  const out: DocStat[] = [];
  if (d.opts.side !== 'borrowed') out.push({ label: 'To get', value: money(t.toGet), tone: 'in' });
  if (d.opts.side !== 'lent') out.push({ label: 'To give', value: money(t.toGive), tone: 'out' });
  if (d.opts.side === 'both') {
    const net = t.toGet - t.toGive;
    out.push({ label: net >= 0 ? 'Net: you get' : 'Net: you give', value: money(Math.abs(net)), tone: net >= 0 ? 'in' : 'out' });
  }
  return out;
}

export function summaryTable(d: KanksReportData): DocTable {
  const s = sides(d.opts);
  const columns = [
    { title: 'Sl', width: 4, align: 'right' as const },
    { title: 'Person', width: 22 },
  ];
  for (const side of s) {
    columns.push(
      { title: SIDE[side].loan, width: 12, align: 'right' as const },
      { title: SIDE[side].back, width: 12, align: 'right' as const },
      { title: SIDE[side].left, width: 12, align: 'right' as const },
    );
  }
  const rows = d.people.map((p, i) => {
    const r: DocCell[] = [
      cell(i + 1, { tone: 'muted' }),
      cell(p.person.name, { sub: d.overdue[p.person.id] ? 'Overdue' : p.person.phone ?? undefined, bold: true }),
    ];
    for (const side of s) {
      const x = p[side];
      r.push(
        cell(moneyOrBlank(x.loaned)),
        cell(moneyOrBlank(x.paid)),
        cell(x.balance > 0 ? money(x.balance) : x.loaned ? (x.extra > 0 ? `${money(x.extra)} extra (added to other side)` : 'Settled') : '', {
          bold: x.balance > 0,
          tone: x.balance > 0 ? (side === 'lent' ? 'in' : 'out') : 'muted',
        }),
      );
    }
    return r;
  });
  const t = totalsFor(d);
  const total: DocCell[] = [cell(''), cell('Total')];
  if (s.includes('lent')) total.push(cell(money(t.lentLoaned)), cell(money(t.lentPaid)), cell(money(t.toGet)));
  if (s.includes('borrowed')) total.push(cell(money(t.borLoaned)), cell(money(t.borPaid)), cell(money(t.toGive)));
  return { heading: 'Summary', columns, rows, total };
}

function paymentDetails(p: KankPaymentView, loans: KankLoanView[], currency: string): string {
  const moved = SIDE[p.dir === 'lent' ? 'borrowed' : 'lent'].heading;
  const dateOf = (id: string) => {
    const l = loans.find(x => x.id === id);
    return l ? ddmmyyyy(l.at) : '?';
  };
  const parts = p.applied.map(a => `${dateOf(a.loanId)} loan ${money(a.amount)}`);
  const bits = [parts.length ? `Payment for ${parts.join(', ')}` : 'Payment'];
  if (p.extra > 0) bits.push(`${currencySign(currency)} ${money(p.extra)} extra, added to "${moved}"`);
  return bits.join(' · ');
}

/** "Extra: from Received back 300.00 AED on 30/11/2026" */
function extraDetails(l: KankLoanView, p: KankPersonDetail, currency: string): string {
  const pay = p[l.dir === 'lent' ? 'borrowed' : 'lent'].payments.find(x => x.id === l.extraOf);
  return pay ? `Extra added from ${SIDE[pay.dir].back} ${currencySign(currency)} ${money(pay.amount)} on ${ddmmyyyy(pay.at)}` : 'Extra (paid more than was owed)';
}

/** Part A (account with running balance) and Part B (loans) for one side of one person. */
export function statementTables(p: KankPersonDetail, side: KankDir, o: KanksReportOptions, currency: string): DocTable[] {
  const x = p[side];
  const S = SIDE[side];
  const items = [...x.loans, ...x.payments].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.createdAt < b.createdAt ? -1 : 1));
  const rows: DocCell[][] = [];
  let bal = 0;
  let brought = 0;
  let sl = 0;
  let given = 0;
  let back = 0;
  for (const it of items) {
    // The extra part of a payment was added to the other side, so it does not lower this side's balance.
    const delta = it.kind === 'loan' ? it.amount : -(it.amount - (it as KankPaymentView).extra);
    if (o.to && it.at >= o.to) continue;
    if (o.from && it.at < o.from) {
      brought += delta;
      continue;
    }
    if (!rows.length && o.from) {
      bal = brought;
      rows.push([cell(''), cell(ddmmyyyy(o.from), { tone: 'muted' }), cell('Brought forward', { tone: 'muted' }), cell(''), cell(''), cell(money(bal))]);
    }
    bal += delta;
    const isLoan = it.kind === 'loan';
    if (isLoan) given += it.amount;
    else back += it.amount;
    const details = isLoan
      ? it.extraOf
        ? extraDetails(it as KankLoanView, p, currency)
        : ['Loan', it.dueAt ? `due ${ddmmyyyy(it.dueAt)}` : null].filter(Boolean).join(' · ')
      : paymentDetails(it as KankPaymentView, x.loans, currency);
    rows.push([
      cell(++sl, { tone: 'muted' }),
      cell(ddmmyyyy(it.at)),
      cell(details, { sub: it.note ?? undefined }),
      cell(isLoan ? money(it.amount) : ''),
      cell(isLoan ? '' : money(it.amount)),
      cell(money(bal), { bold: true, tone: bal > 0 ? (side === 'lent' ? 'in' : 'out') : undefined }),
    ]);
  }
  if (!rows.length && o.from && brought) {
    bal = brought;
    rows.push([cell(''), cell(ddmmyyyy(o.from), { tone: 'muted' }), cell('Brought forward', { tone: 'muted' }), cell(''), cell(''), cell(money(bal))]);
  }
  const tables: DocTable[] = [
    {
      heading: `${p.person.name}: ${S.heading}`,
      columns: [
        { title: 'Sl', width: 4, align: 'right' },
        { title: 'Date', width: 11 },
        { title: 'Details', width: 40 },
        { title: S.loan, width: 13, align: 'right' },
        { title: S.back, width: 14, align: 'right' },
        { title: 'Balance', width: 13, align: 'right' },
      ],
      rows,
      total: [cell(''), cell('Total'), cell(''), cell(money(given)), cell(money(back)), cell(money(bal))],
    },
  ];

  const loans = x.loans.filter(l => o.includeSettled || l.remaining > 0);
  if (loans.length) {
    tables.push({
      heading: o.includeSettled ? 'Loans' : 'Loans still open',
      columns: [
        { title: 'Sl', width: 4, align: 'right' },
        { title: 'Loan date', width: 13 },
        { title: 'Amount', width: 13, align: 'right' },
        { title: 'Paid', width: 13, align: 'right' },
        { title: 'Left', width: 13, align: 'right' },
        { title: 'Due date', width: 13 },
        { title: 'Status', width: 12 },
      ],
      rows: loans.map((l, i) => [
        cell(i + 1, { tone: 'muted' }),
        cell(ddmmyyyy(l.at), { sub: l.extraOf ? 'Extra' : l.note ?? undefined }),
        cell(money(l.amount)),
        cell(moneyOrBlank(l.paid)),
        cell(l.remaining > 0 ? money(l.remaining) : '', { bold: true }),
        cell(l.dueAt ? ddmmyyyy(l.dueAt) : ''),
        loanStatus(l),
      ]),
      total: [
        cell(''),
        cell('Total'),
        cell(money(loans.reduce((a, l) => a + l.amount, 0))),
        cell(money(loans.reduce((a, l) => a + l.paid, 0))),
        cell(money(loans.reduce((a, l) => a + l.remaining, 0))),
        cell(''),
        cell(''),
      ],
    });
  }
  return tables;
}

function loanStatus(l: KankLoanView): DocCell {
  if (l.remaining <= 0) return cell('Paid', { tone: 'muted' });
  if (l.overdue) return cell('Overdue', { tone: 'out', bold: true });
  if (l.paid > 0) return cell('Part paid', { tone: 'warn' });
  return cell('Open');
}

function personTables(p: KankPersonDetail, o: KanksReportOptions, currency: string): DocTable[] {
  return sides(o)
    .filter(s => p[s].loans.length || p[s].payments.length)
    .flatMap(s => statementTables(p, s, o, currency));
}

export function kanksTitle(d: KanksReportData): string {
  if (d.opts.kind === 'person') return `${d.people[0]?.person.name ?? 'Person'}: Dues statement`;
  return d.opts.kind === 'full' ? 'Dues: full report' : 'Dues summary';
}

export function buildKanksDoc(d: KanksReportData): ReportDoc {
  const o = d.opts;
  const tables: DocTable[] = [];
  const info = infoLines(d);
  if (o.kind === 'person' && d.people[0]) {
    const p = d.people[0].person;
    if (p.phone) info.unshift(`Phone: ${p.phone}`);
  }
  if (o.kind !== 'person' && d.people.length) tables.push(summaryTable(d));
  if (o.kind !== 'summary') for (const p of d.people) tables.push(...personTables(p, o, d.currency));
  return {
    title: kanksTitle(d),
    info,
    generatedAt: new Date(),
    stats: stats(d),
    tables,
    emptyText: o.overdueOnly ? 'Nobody has overdue loans.' : 'Nothing to show: no open dues for these options.',
  };
}

// ---------------------------------------------------------------- Excel

export function buildKanksSheets(d: KanksReportData): XSheet[] {
  const s = sides(d.opts);
  const summaryHead = ['Sl', 'Person', 'Phone', 'Overdue'];
  for (const side of s) summaryHead.push(SIDE[side].loan, SIDE[side].back, SIDE[side].left);
  const summary: XSheet = {
    name: 'Summary',
    widths: [6, 22, 16, 9, 13, 14, 13, 13, 14, 13],
    rows: [
      summaryHead,
      ...d.people.map((p, i) => {
        const r: any[] = [{ v: i + 1, s: 'int' }, p.person.name, p.person.phone ?? '', d.overdue[p.person.id] ? 'Yes' : ''];
        for (const side of s) r.push(xMoney(p[side].loaned, true), xMoney(p[side].paid, true), xMoney(p[side].balance, true));
        return r;
      }),
    ],
  };
  const loans: XSheet = {
    name: 'Loans',
    widths: [6, 22, 12, 12, 13, 13, 13, 12, 11, 30],
    rows: [['Sl', 'Person', 'Date', 'Side', 'Amount', 'Paid', 'Left', 'Due date', 'Status', 'Note']],
  };
  const payments: XSheet = {
    name: 'Payments',
    widths: [6, 22, 12, 14, 13, 44, 13, 30],
    rows: [['Sl', 'Person', 'Date', 'Side', 'Amount', 'Paid towards', 'Extra', 'Note']],
  };
  for (const p of d.people) {
    for (const side of s) {
      for (const l of p[side].loans) {
        if (!d.opts.includeSettled && l.remaining <= 0 && d.opts.kind === 'summary') continue;
        loans.rows.push([
          { v: loans.rows.length, s: 'int' },
          p.person.name,
          new Date(l.at),
          side === 'lent' ? 'Given' : 'Taken',
          xMoney(l.amount, true),
          xMoney(l.paid, true),
          xMoney(l.remaining, true),
          l.dueAt ? new Date(l.dueAt) : null,
          loanStatus(l).text,
          l.note ?? '',
        ]);
      }
      for (const pay of p[side].payments) {
        payments.rows.push([
          { v: payments.rows.length, s: 'int' },
          p.person.name,
          new Date(pay.at),
          side === 'lent' ? 'Received' : 'Paid back',
          xMoney(pay.amount, true),
          pay.applied
            .map(a => {
              const l = p[side].loans.find(x => x.id === a.loanId);
              return `${l ? ddmmyyyy(l.at) : '?'}: ${money(a.amount)}${a.auto ? ' (oldest first)' : ''}`;
            })
            .join(', '),
          xMoney(pay.extra),
          pay.note ?? '',
        ]);
      }
    }
  }
  return [summary, loans, payments];
}
