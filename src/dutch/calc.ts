/**
 * Go Dutch math (no database): split one expense, members' balances, and the fewest payments to settle up.
 * Money is whole fils. Percent values are hundredths of a percent (50% = 5000), so 33.33% is exact.
 */

export type SplitMode = 'equal' | 'percent' | 'shares';

/** 100% in the units percent values are kept in. */
export const PERCENT_FULL = 10000;

export interface SplitInput {
  memberId: string;
  /** percent: hundredths of a percent; shares: number of shares; equal: ignored. */
  value?: number | null;
}

/**
 * Each member's part of `amount`. The parts always add up to `amount`: fils left over from rounding down go to the payer
 * if the payer has a part, else to the first member with a part.
 * Returns null when the split is not valid (see `splitProblem`).
 */
export function splitAmounts(amount: number, mode: SplitMode, members: SplitInput[], payerId: string): Map<string, number> | null {
  if (splitProblem(amount, mode, members)) return null;
  const weight = (m: SplitInput) => (mode === 'equal' ? 1 : Math.max(0, m.value ?? 0));
  const total = mode === 'percent' ? PERCENT_FULL : members.reduce((s, m) => s + weight(m), 0);
  const out = new Map<string, number>();
  let given = 0;
  for (const m of members) {
    const part = Math.floor((amount * weight(m)) / total);
    out.set(m.memberId, part);
    given += part;
  }
  const left = amount - given;
  if (left) {
    const taker = (out.has(payerId) && weight(members.find(m => m.memberId === payerId)!) > 0
      ? payerId
      : members.find(m => weight(m) > 0)!.memberId);
    out.set(taker, out.get(taker)! + left);
  }
  return out;
}

/** Why Save must stay off, or null when the expense can be saved. */
export function splitProblem(amount: number, mode: SplitMode, members: SplitInput[]): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter an amount';
  if (!members.length) return 'Tick at least one person';
  if (mode === 'percent') {
    const sum = members.reduce((s, m) => s + (m.value ?? 0), 0);
    if (members.some(m => (m.value ?? 0) < 0)) return 'Percent cannot be below 0';
    if (sum !== PERCENT_FULL) return `Percent adds up to ${formatPercent(sum)}, needs 100`;
  }
  if (mode === 'shares') {
    if (members.some(m => (m.value ?? 0) < 0)) return 'Shares cannot be below 0';
    if (!members.some(m => (m.value ?? 0) > 0)) return 'Give at least one person a share';
  }
  return null;
}

/** 5000 -> "50", 3333 -> "33.33". */
export function formatPercent(v: number): string {
  const s = (v / 100).toFixed(2);
  return s.replace(/\.?0+$/, '');
}

/** "33.33" -> 3333; null when it is not a number with at most 2 decimals. */
export function parsePercent(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const [a, b = ''] = t.split('.');
  return Number(a) * 100 + Number((b + '00').slice(0, 2));
}

export interface MemberTotals {
  memberId: string;
  /** What they paid for the group's expenses. */
  paid: number;
  /** Their part of all expenses. */
  share: number;
  /** Settle-up payments they made (−) / got (+) are included: paid − share + sent − received. */
  balance: number;
}

/**
 * Balance per member: + gets money back, − has to give. Payments already made move it toward 0:
 * the one who paid gets +amount, the one who got it −amount.
 */
export function memberTotals(
  memberIds: string[],
  expenses: { paidBy: string; splits: { memberId: string; amount: number }[]; amount: number }[],
  payments: { from: string; to: string; amount: number }[],
): MemberTotals[] {
  const t = new Map(memberIds.map(id => [id, { memberId: id, paid: 0, share: 0, balance: 0 }]));
  const get = (id: string) => {
    if (!t.has(id)) t.set(id, { memberId: id, paid: 0, share: 0, balance: 0 });
    return t.get(id)!;
  };
  for (const e of expenses) {
    get(e.paidBy).paid += e.amount;
    for (const s of e.splits) get(s.memberId).share += s.amount;
  }
  for (const m of t.values()) m.balance = m.paid - m.share;
  for (const p of payments) {
    get(p.from).balance += p.amount;
    get(p.to).balance -= p.amount;
  }
  return [...t.values()];
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/** Fewest payments: the one who owes most pays the one owed most the smaller of the two, until all are 0. */
export function settleUp(balances: { memberId: string; balance: number }[]): Transfer[] {
  const bal = balances.filter(b => b.balance !== 0).map(b => ({ id: b.memberId, v: b.balance }));
  const out: Transfer[] = [];
  for (let guard = 0; guard < 1000; guard++) {
    let debtor: (typeof bal)[number] | undefined;
    let creditor: (typeof bal)[number] | undefined;
    for (const b of bal) {
      if (b.v < 0 && (!debtor || b.v < debtor.v)) debtor = b;
      if (b.v > 0 && (!creditor || b.v > creditor.v)) creditor = b;
    }
    if (!debtor || !creditor) break;
    const pay = Math.min(-debtor.v, creditor.v);
    out.push({ from: debtor.id, to: creditor.id, amount: pay });
    debtor.v += pay;
    creditor.v -= pay;
  }
  return out;
}
