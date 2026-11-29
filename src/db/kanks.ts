/**
 * Kanks: money lent to people and borrowed from people.
 *
 *   kank_txns.kind = 'loan'    -> money given out (dir 'lent': they owe me) or taken (dir 'borrowed': I owe them)
 *   kank_txns.kind = 'payment' -> money coming back on that side (dir 'lent': they paid me, 'borrowed': I paid them)
 *   kank_allocs                -> optional link of part of a payment to a particular loan
 *
 * Any part of a payment that is not linked to a loan pays the oldest open loans first.
 * Kanks are separate from the books, Perse and bank: they never change those balances.
 */
import { Executor, query, transaction } from './database';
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
  /** Paid more than all the loans on this side. */
  extra: number;
}

export interface KankSide {
  dir: KankDir;
  loaned: number;
  paid: number;
  /** loaned - paid. Negative means paid more than was owed. */
  balance: number;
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
  return { dir, loaned, paid, balance: loaned - paid, loans: loanViews, payments: paymentViews };
}

// ---------- Rows ----------

function toPerson(r: any): KankPerson {
  return { id: r.id, name: r.name, phone: r.phone ?? null, note: r.note ?? null, createdAt: r.created_at };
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
    if (await personByName(tx, name)) throw new Error(`"${name}" is already in Kanks`);
    id = uuid();
    await tx.execute('INSERT INTO kank_people (id, name, phone, note, created_at) VALUES (?, ?, ?, ?, ?)', [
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
  });
}

/** Deleting a loan unlinks payments made to it: that money then pays the oldest other loans. */
export async function deleteKankTxn(id: string): Promise<void> {
  await transaction(async tx => {
    await tx.execute('DELETE FROM kank_allocs WHERE payment_id = ? OR loan_id = ?', [id, id]);
    await tx.execute('DELETE FROM kank_txns WHERE id = ?', [id]);
  });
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
