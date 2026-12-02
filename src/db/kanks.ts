/**
 * Kanks: money lent to people and borrowed from people.
 *
 *   kank_txns.kind = 'loan'    -> money given out (dir 'lent': they owe me) or taken (dir 'borrowed': I owe them)
 *   kank_txns.kind = 'payment' -> money coming back on that side (dir 'lent': they paid me, 'borrowed': I paid them)
 *   kank_allocs                -> optional link of part of a payment to a particular loan
 *
 * Any part of a payment that is not linked to a loan pays the oldest open loans first.
 * Paid more than was owed on a side: the extra becomes a loan on the other side ("Extra", kank_txns.extra_of =
 * the payment). syncExtras() keeps those rows in step after every change; they cannot be edited directly.
 * Kanks are separate from the books, Perse and bank: they never change those balances.
 */
import { Executor, query, transaction } from './database';
import { writeLog } from './logs';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';

export type KankDir = 'lent' | 'borrowed';
export type KankKind = 'loan' | 'payment';

export interface KankPerson {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  createdAt: string;
  /** Added from Kanks: listed there even before any loan or payment. */
  inKanks: boolean;
}

export interface KankTxn {
  id: string;
  personId: string;
  kind: KankKind;
  dir: KankDir;
  amount: number;
  note: string | null;
  at: string;
  dueAt: string | null;
  createdAt: string;
  /** Loans only: made from this payment's extra (paid more than was owed on the other side). */
  extraOf: string | null;
}

export interface KankAlloc {
  paymentId: string;
  loanId: string;
  amount: number;
}

/** How much of a payment went to a loan. `auto` = not linked by the user, applied oldest-first. */
export interface KankApplied {
  paymentId: string;
  loanId: string;
  amount: number;
  at: string;
  auto: boolean;
}

export interface KankLoanView extends KankTxn {
  paid: number;
  remaining: number;
  overdue: boolean;
  applied: KankApplied[];
}

export interface KankPaymentView extends KankTxn {
  applied: KankApplied[];
  /** Paid more than all the loans on this side. It is moved to the other side as an "Extra" loan. */
  extra: number;
}

export interface KankSide {
  dir: KankDir;
  loaned: number;
  paid: number;
  /** What is still open on this side's loans. Money paid over is not taken off here: it is moved to the other side. */
  balance: number;
  /** Paid more than was owed on this side (added to the other side as Extra). */
  extra: number;
  loans: KankLoanView[];
  payments: KankPaymentView[];
}

export interface KankPersonDetail {
  person: KankPerson;
  lent: KankSide;
  borrowed: KankSide;
  /** Every loan and payment, newest first. */
  history: (KankLoanView | KankPaymentView)[];
}

export interface KankPersonSummary extends KankPerson {
  /** They owe me. */
  toGet: number;
  /** I owe them. */
  toGive: number;
  openLoans: number;
  overdue: boolean;
  lastAt: string | null;
  count: number;
}

const byDate = (a: KankTxn, b: KankTxn) =>
  a.at < b.at ? -1 : a.at > b.at ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;

/**
 * Works out what is still open on one side (lent or borrowed) of one person.
 * 1. Links the user made are applied first (never more than what the loan still needs).
 * 2. The rest of every payment, oldest payment first, pays the oldest open loans.
 */
export function computeSide(dir: KankDir, txns: KankTxn[], allocs: KankAlloc[], now = nowISO()): KankSide {
  const loans = txns.filter(t => t.kind === 'loan' && t.dir === dir).sort(byDate);
  const payments = txns.filter(t => t.kind === 'payment' && t.dir === dir).sort(byDate);
  const remaining = new Map(loans.map(l => [l.id, l.amount]));
  const left = new Map(payments.map(p => [p.id, p.amount]));
  const applied: KankApplied[] = [];

  for (const p of payments) {
    for (const a of allocs.filter(x => x.paymentId === p.id)) {
      const need = remaining.get(a.loanId);
      if (need === undefined) continue;
      const amt = Math.min(a.amount, need, left.get(p.id)!);
      if (amt <= 0) continue;
      remaining.set(a.loanId, need - amt);
      left.set(p.id, left.get(p.id)! - amt);
      applied.push({ paymentId: p.id, loanId: a.loanId, amount: amt, at: p.at, auto: false });
    }
  }
  for (const p of payments) {
    for (const l of loans) {
      const rest = left.get(p.id)!;
      if (rest <= 0) break;
      const need = remaining.get(l.id)!;
      if (need <= 0) continue;
      // An Extra (overpaid) amount can only be paid by payments made after it, never by an earlier payment.
      if (l.extraOf && byDate(l, p) > 0) continue;
      const amt = Math.min(rest, need);
      remaining.set(l.id, need - amt);
      left.set(p.id, rest - amt);
      applied.push({ paymentId: p.id, loanId: l.id, amount: amt, at: p.at, auto: true });
    }
  }

  const loanViews: KankLoanView[] = loans.map(l => {
    const rem = remaining.get(l.id)!;
    return {
      ...l,
      paid: l.amount - rem,
      remaining: rem,
      overdue: rem > 0 && !!l.dueAt && l.dueAt < now,
      applied: applied.filter(a => a.loanId === l.id),
    };
  });
  const paymentViews: KankPaymentView[] = payments.map(p => ({
    ...p,
    applied: applied.filter(a => a.paymentId === p.id),
    extra: left.get(p.id)!,
  }));
  const loaned = loans.reduce((s, l) => s + l.amount, 0);
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const balance = loanViews.reduce((s, l) => s + l.remaining, 0);
  const extra = paymentViews.reduce((s, p) => s + p.extra, 0);
  return { dir, loaned, paid, balance, extra, loans: loanViews, payments: paymentViews };
}

// ---------- Rows ----------

function toPerson(r: any): KankPerson {
  return { id: r.id, name: r.name, phone: r.phone ?? null, note: r.note ?? null, createdAt: r.created_at, inKanks: !!r.in_kanks };
}

function toTxn(r: any): KankTxn {
  return {
    id: r.id,
    personId: r.person_id,
    kind: r.kind,
    dir: r.dir,
    amount: Number(r.amount),
    note: r.note ?? null,
    at: r.at,
    dueAt: r.due_at ?? null,
    createdAt: r.created_at,
    extraOf: r.extra_of ?? null,
  };
}

function toAlloc(r: any): KankAlloc {
  return { paymentId: r.payment_id, loanId: r.loan_id, amount: Number(r.amount) };
}

async function loadAll(personId?: string) {
  const where = personId ? 'WHERE person_id = ?' : '';
  const params = personId ? [personId] : [];
  const txns = (await query(`SELECT * FROM kank_txns ${where}`, params)).map(toTxn);
  const allocs = (
    await query(
      personId
        ? 'SELECT a.* FROM kank_allocs a JOIN kank_txns t ON t.id = a.payment_id WHERE t.person_id = ?'
        : 'SELECT * FROM kank_allocs',
      params,
    )
  ).map(toAlloc);
  return { txns, allocs };
}

// ---------- People ----------

export async function listKankPeople(): Promise<KankPersonSummary[]> {
  const people = (await query('SELECT * FROM kank_people ORDER BY name COLLATE NOCASE')).map(toPerson);
  const { txns, allocs } = await loadAll();
  const now = nowISO();
  return people.map(p => {
    const mine = txns.filter(t => t.personId === p.id);
    const ids = new Set(mine.map(t => t.id));
    const myAllocs = allocs.filter(a => ids.has(a.paymentId));
    const lent = computeSide('lent', mine, myAllocs, now);
    const borrowed = computeSide('borrowed', mine, myAllocs, now);
    const open = [...lent.loans, ...borrowed.loans].filter(l => l.remaining > 0);
    return {
      ...p,
      toGet: lent.balance,
      toGive: borrowed.balance,
      openLoans: open.length,
      overdue: open.some(l => l.overdue),
      lastAt: mine.reduce<string | null>((m, t) => (!m || t.at > m ? t.at : m), null),
      count: mine.length,
    };
  });
}

export async function kankTotals(): Promise<{ toGet: number; toGive: number }> {
  const list = await listKankPeople();
  return {
    toGet: list.reduce((s, p) => s + Math.max(0, p.toGet), 0),
    toGive: list.reduce((s, p) => s + Math.max(0, p.toGive), 0),
  };
}

/** `excludeTxnId` leaves one entry out, so its form can show what is open without it. */
export async function getKankPerson(id: string, excludeTxnId?: string): Promise<KankPersonDetail | null> {
  const rows = await query('SELECT * FROM kank_people WHERE id = ?', [id]);
  if (!rows[0]) return null;
  let { txns, allocs } = await loadAll(id);
  if (excludeTxnId) {
    txns = txns.filter(t => t.id !== excludeTxnId);
    allocs = allocs.filter(a => a.paymentId !== excludeTxnId);
  }
  const lent = computeSide('lent', txns, allocs);
  const borrowed = computeSide('borrowed', txns, allocs);
  const history = [...lent.loans, ...lent.payments, ...borrowed.loans, ...borrowed.payments].sort(byDate).reverse();
  return { person: toPerson(rows[0]), lent, borrowed, history };
}

function cleanName(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) throw new Error('Give the person a name');
  return n;
}

async function personByName(tx: Executor, name: string): Promise<string | null> {
  const r = await tx.execute('SELECT id FROM kank_people WHERE name = ? COLLATE NOCASE LIMIT 1', [name]);
  return (r.rows?.[0] as any)?.id ?? null;
}

export async function createKankPerson(input: { name: string; phone?: string; note?: string }): Promise<string> {
  const name = cleanName(input.name);
  let id = '';
  await transaction(async tx => {
    const existing = await personByName(tx, name);
    if (existing) {
      // Already in the shared People list (e.g. added from a book entry): add them to Kanks.
      const r = await tx.execute('SELECT in_kanks FROM kank_people WHERE id = ?', [existing]);
      if ((r.rows?.[0] as any)?.in_kanks) throw new Error(`"${name}" is already in Kanks`);
      await tx.execute('UPDATE kank_people SET in_kanks = 1 WHERE id = ?', [existing]);
      id = existing;
      return;
    }
    id = uuid();
    await tx.execute('INSERT INTO kank_people (id, name, phone, note, created_at, in_kanks) VALUES (?, ?, ?, ?, ?, 1)', [
      id,
      name,
      input.phone?.trim() || null,
      input.note?.trim() || null,
      nowISO(),
    ]);
  });
  return id;
}

export async function updateKankPerson(id: string, input: { name: string; phone?: string; note?: string }): Promise<void> {
  const name = cleanName(input.name);
  await transaction(async tx => {
    const other = await personByName(tx, name);
    if (other && other !== id) throw new Error(`"${name}" is already in Kanks`);
    await tx.execute('UPDATE kank_people SET name = ?, phone = ?, note = ? WHERE id = ?', [
      name,
      input.phone?.trim() || null,
      input.note?.trim() || null,
      id,
    ]);
  });
}

/** Deletes the person with all their loans and payments. Book / Perse entries keep their amounts, without the person. */
export async function deleteKankPerson(id: string): Promise<void> {
  await transaction(async tx => {
    const txns = await tx.execute('SELECT id FROM kank_txns WHERE person_id = ? AND extra_of IS NULL ORDER BY at', [id]);
    for (const r of txns.rows ?? []) await logKankTxn(tx, r.id, 'deleted', { detail: 'The person was deleted' });
    await tx.execute('UPDATE entries SET person_id = NULL, updated_at = ? WHERE person_id = ?', [nowISO(), id]);
    await tx.execute(
      'DELETE FROM kank_allocs WHERE payment_id IN (SELECT id FROM kank_txns WHERE person_id = ?) OR loan_id IN (SELECT id FROM kank_txns WHERE person_id = ?)',
      [id, id],
    );
    await tx.execute('DELETE FROM kank_txns WHERE person_id = ?', [id]);
    await tx.execute('DELETE FROM kank_people WHERE id = ?', [id]);
  });
}

// ---------- Loans and payments ----------

export interface KankTxnInput {
  /** An existing person, or a name: an existing person with that name is used, otherwise one is created. */
  personId?: string;
  personName?: string;
  kind: KankKind;
  dir: KankDir;
  amount: number;
  at: string;
  dueAt?: string | null;
  note?: string;
  /** Payments only: the parts linked to particular loans. The rest pays the oldest loans. */
  allocations?: { loanId: string; amount: number }[];
}

async function resolvePerson(tx: Executor, input: KankTxnInput): Promise<string> {
  if (input.personId) return input.personId;
  const name = cleanName(input.personName ?? '');
  const found = await personByName(tx, name);
  if (found) return found;
  const id = uuid();
  await tx.execute('INSERT INTO kank_people (id, name, phone, note, created_at) VALUES (?, ?, NULL, NULL, ?)', [
    id,
    name,
    nowISO(),
  ]);
  return id;
}

async function writeAllocations(tx: Executor, paymentId: string, personId: string, input: KankTxnInput) {
  await tx.execute('DELETE FROM kank_allocs WHERE payment_id = ?', [paymentId]);
  if (input.kind !== 'payment') return;
  const list = (input.allocations ?? []).filter(a => a.amount > 0);
  const total = list.reduce((s, a) => s + a.amount, 0);
  if (total > input.amount) throw new Error('The linked amounts are more than the payment');
  for (const a of list) {
    const r = await tx.execute("SELECT id FROM kank_txns WHERE id = ? AND person_id = ? AND kind = 'loan' AND dir = ?", [
      a.loanId,
      personId,
      input.dir,
    ]);
    if (!r.rows?.[0]) throw new Error('A linked loan was not found');
    await tx.execute('INSERT INTO kank_allocs (id, payment_id, loan_id, amount) VALUES (?, ?, ?, ?)', [
      uuid(),
      paymentId,
      a.loanId,
      a.amount,
    ]);
  }
}

/** Log line for a Kanks loan / payment (read from the table, so call it before a delete / after a write). */
async function logKankTxn(
  tx: Executor,
  id: string,
  action: 'added' | 'edited' | 'deleted',
  extra: { oldAmount?: number | null; detail?: string | null } = {},
) {
  const r = await tx.execute(
    'SELECT k.*, p.name AS p_name FROM kank_txns k LEFT JOIN kank_people p ON p.id = k.person_id WHERE k.id = ?',
    [id],
  );
  const k = r.rows?.[0];
  if (!k) return;
  // Money out: I lent, or I paid back what I borrowed.
  const out = (k.kind === 'loan') === (k.dir === 'lent');
  await writeLog(tx, {
    action,
    what: k.kind === 'loan' ? 'loan' : 'payment',
    placeKind: 'kank',
    placeId: k.person_id,
    placeName: k.p_name ?? null,
    type: out ? 'out' : 'in',
    amount: Number(k.amount),
    category: k.kind === 'loan' ? (k.dir === 'lent' ? 'I gave' : 'I took') : k.dir === 'lent' ? 'Paid to me' : 'I paid',
    note: k.note ?? null,
    refId: k.id,
    refAt: k.at,
    ...extra,
  });
}

function checkAmount(amount: number) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Enter an amount');
}

export async function addKankTxn(input: KankTxnInput): Promise<{ id: string; personId: string }> {
  checkAmount(input.amount);
  const id = uuid();
  let personId = '';
  await transaction(async tx => {
    personId = await resolvePerson(tx, input);
    const now = nowISO();
    await tx.execute(
      `INSERT INTO kank_txns (id, person_id, kind, dir, amount, note, at, due_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        personId,
        input.kind,
        input.dir,
        input.amount,
        input.note?.trim() || null,
        input.at,
        input.kind === 'loan' ? input.dueAt ?? null : null,
        now,
        now,
      ],
    );
    await writeAllocations(tx, id, personId, input);
    await syncExtras(tx, personId);
    await logKankTxn(tx, id, 'added');
  });
  return { id, personId };
}

export async function getKankTxn(id: string): Promise<(KankTxn & { allocations: KankAlloc[] }) | null> {
  const rows = await query('SELECT * FROM kank_txns WHERE id = ?', [id]);
  if (!rows[0]) return null;
  const allocations = (await query('SELECT * FROM kank_allocs WHERE payment_id = ?', [id])).map(toAlloc);
  return { ...toTxn(rows[0]), allocations };
}

/** Person, kind and side stay the same; amount, dates, note and links can change. */
export async function updateKankTxn(
  id: string,
  input: Pick<KankTxnInput, 'amount' | 'at' | 'dueAt' | 'note' | 'allocations'>,
): Promise<void> {
  checkAmount(input.amount);
  const cur = await getKankTxn(id);
  if (!cur) throw new Error('Entry not found');
  if (cur.extraOf) throw new Error(EXTRA_LOCKED);
  await transaction(async tx => {
    await tx.execute('UPDATE kank_txns SET amount = ?, at = ?, due_at = ?, note = ?, updated_at = ? WHERE id = ?', [
      input.amount,
      input.at,
      cur.kind === 'loan' ? input.dueAt ?? null : null,
      input.note?.trim() || null,
      nowISO(),
      id,
    ]);
    if (cur.kind === 'payment') {
      await writeAllocations(tx, id, cur.personId, {
        kind: 'payment',
        dir: cur.dir,
        amount: input.amount,
        at: input.at,
        allocations: input.allocations,
      });
    }
    await syncExtras(tx, cur.personId);
    const changes: string[] = [];
    if (cur.at.slice(0, 10) !== input.at.slice(0, 10)) changes.push('Date changed');
    if ((cur.note ?? '') !== (input.note?.trim() || '')) changes.push('Note changed');
    if (cur.amount !== input.amount || changes.length) {
      await logKankTxn(tx, id, 'edited', {
        oldAmount: cur.amount !== input.amount ? cur.amount : null,
        detail: changes.join('\n') || null,
      });
    }
  });
}

/** Deleting a loan unlinks payments made to it: that money then pays the oldest other loans. */
export async function deleteKankTxn(id: string): Promise<void> {
  const cur = await getKankTxn(id);
  if (!cur) return;
  if (cur.extraOf) throw new Error(EXTRA_LOCKED);
  await transaction(async tx => {
    await logKankTxn(tx, id, 'deleted');
    await tx.execute('DELETE FROM kank_allocs WHERE payment_id = ? OR loan_id = ?', [id, id]);
    await tx.execute('DELETE FROM kank_txns WHERE id = ?', [id]);
    await syncExtras(tx, cur.personId);
  });
}

// ---------- Extra (paid more than was owed) ----------

export const EXTRA_LOCKED = 'This comes from a payment that was more than was owed. Change that payment instead.';

const OTHER: Record<KankDir, KankDir> = { lent: 'borrowed', borrowed: 'lent' };

/**
 * Makes the "Extra" loans match what each payment paid over: one Extra loan per overpaid payment, on the other
 * side, same date. Repeats because an Extra loan can change what is open on the other side (and so its extras).
 */
export async function syncExtras(tx: Executor, personId: string): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const txns = ((await tx.execute('SELECT * FROM kank_txns WHERE person_id = ?', [personId])).rows ?? []).map(toTxn);
    const allocs = (
      (
        await tx.execute('SELECT a.* FROM kank_allocs a JOIN kank_txns t ON t.id = a.payment_id WHERE t.person_id = ?', [
          personId,
        ])
      ).rows ?? []
    ).map(toAlloc);
    const extraOf = new Map(txns.filter(t => t.extraOf).map(t => [t.extraOf!, t]));
    const payments = new Map(txns.filter(t => t.kind === 'payment').map(t => [t.id, t]));
    const views = [...computeSide('lent', txns, allocs).payments, ...computeSide('borrowed', txns, allocs).payments];
    let changed = false;
    const now = nowISO();
    for (const p of views) {
      const row = extraOf.get(p.id);
      const dir = OTHER[p.dir];
      if (p.extra > 0 && !row) {
        await tx.execute(
          `INSERT INTO kank_txns (id, person_id, kind, dir, amount, note, at, due_at, created_at, updated_at, extra_of)
           VALUES (?, ?, 'loan', ?, ?, NULL, ?, NULL, ?, ?, ?)`,
          [uuid(), personId, dir, p.extra, p.at, now, now, p.id],
        );
        changed = true;
      } else if (p.extra > 0 && row && (row.amount !== p.extra || row.at !== p.at || row.dir !== dir)) {
        await tx.execute('UPDATE kank_txns SET amount = ?, at = ?, dir = ?, updated_at = ? WHERE id = ?', [
          p.extra,
          p.at,
          dir,
          now,
          row.id,
        ]);
        changed = true;
      } else if (p.extra <= 0 && row) {
        await tx.execute('DELETE FROM kank_allocs WHERE loan_id = ?', [row.id]);
        await tx.execute('DELETE FROM kank_txns WHERE id = ?', [row.id]);
        changed = true;
      }
    }
    // Extra loans whose payment is gone.
    for (const [pid, row] of extraOf) {
      if (!payments.has(pid)) {
        await tx.execute('DELETE FROM kank_allocs WHERE loan_id = ?', [row.id]);
        await tx.execute('DELETE FROM kank_txns WHERE id = ?', [row.id]);
        changed = true;
      }
    }
    if (!changed) return;
  }
}

/** Run at app start and after a restore: brings every person's Extra loans up to date (also older data). */
export async function syncAllKankExtras(): Promise<void> {
  const ids = (await query('SELECT DISTINCT person_id FROM kank_txns')).map((r: any) => r.person_id as string);
  for (const id of ids) await transaction(tx => syncExtras(tx, id));
}

/** Records a payment for exactly what is still open on this loan, linked to it. */
export async function markKankLoanPaid(loanId: string, at = nowISO()): Promise<void> {
  const loan = await getKankTxn(loanId);
  if (!loan || loan.kind !== 'loan') throw new Error('Loan not found');
  const detail = await getKankPerson(loan.personId);
  const view = detail?.[loan.dir].loans.find(l => l.id === loanId);
  if (!view || view.remaining <= 0) throw new Error('This loan is already paid');
  await addKankTxn({
    personId: loan.personId,
    kind: 'payment',
    dir: loan.dir,
    amount: view.remaining,
    at,
    allocations: [{ loanId, amount: view.remaining }],
  });
}

// ---------- Extra history (one block per payment that was more than was owed) ----------

export interface KankBalances {
  /** They owe me. */
  owesYou: number;
  /** I owe them. */
  youOwe: number;
}

export interface KankExtraBlock {
  payment: KankTxn;
  /** How much of it was more than was owed. */
  extra: number;
  /** The side the extra was added to. */
  movedTo: KankDir;
  before: KankBalances;
  after: KankBalances;
  /** What happened after, up to the next extra payment (loans and payments). */
  then: { txn: KankTxn; balances: KankBalances }[];
  now: KankBalances;
}

function balancesOf(list: KankTxn[], extraOf: Map<string, number>): KankBalances {
  let lent = 0;
  let borrowed = 0;
  for (const t of list) {
    // The extra part of a payment is not taken off its own side: it was added to the other side.
    const v = t.kind === 'loan' ? t.amount : -(t.amount - (extraOf.get(t.id) ?? 0));
    if (t.dir === 'lent') lent += v;
    else borrowed += v;
  }
  return { owesYou: Math.max(0, lent), youOwe: Math.max(0, borrowed) };
}

/** Walks the person's entries in date order; every overpaid payment starts a block. Pure (for tests). */
export function extraHistory(txns: KankTxn[], allocs: KankAlloc[]): KankExtraBlock[] {
  const extraOf = new Map<string, number>();
  for (const dir of ['lent', 'borrowed'] as const) {
    for (const p of computeSide(dir, txns, allocs).payments) if (p.extra > 0) extraOf.set(p.id, p.extra);
  }
  const extraLoan = new Map(txns.filter(t => t.extraOf).map(t => [t.extraOf!, t]));
  const done: KankTxn[] = [];
  const blocks: KankExtraBlock[] = [];
  let cur: KankExtraBlock | null = null;
  for (const t of txns.filter(x => !x.extraOf).sort(byDate)) {
    const extra = t.kind === 'payment' ? extraOf.get(t.id) ?? 0 : 0;
    if (extra > 0) {
      const before = balancesOf(done, extraOf);
      done.push(t);
      const loan = extraLoan.get(t.id);
      if (loan) done.push(loan);
      const after = balancesOf(done, extraOf);
      cur = { payment: t, extra, movedTo: OTHER[t.dir], before, after, then: [], now: after };
      blocks.push(cur);
    } else {
      done.push(t);
      if (cur) {
        const balances = balancesOf(done, extraOf);
        cur.then.push({ txn: t, balances });
        cur.now = balances;
      }
    }
  }
  return blocks;
}

export async function getKankExtraHistory(personId: string): Promise<KankExtraBlock[]> {
  const { txns, allocs } = await loadAll(personId);
  return extraHistory(txns, allocs);
}
