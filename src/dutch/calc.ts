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
  /** Shares: this person's share is paid by that member (they pay 0, the payer has one share more). */
  coveredBy?: string | null;
}

/**
 * Each member's part of `amount`. The parts always add up to `amount`. Fils left over from rounding down go one each to
 * the biggest remainders (fair, "largest remainder"); on a tie the payer comes first, then list order.
 * Returns null when the split is not valid (see `splitProblem`).
 */
export function splitAmounts(amount: number, mode: SplitMode, members: SplitInput[], payerId: string): Map<string, number> | null {
  if (splitProblem(amount, mode, members)) return null;
  const weights = members.map(m => ({ id: m.memberId, w: mode === 'equal' ? 1 : Math.max(0, m.value ?? 0) }));
  const payerFirst = [...weights].sort((a, b) => Number(b.id === payerId) - Number(a.id === payerId));
  const parts = allocate(amount, payerFirst, mode === 'percent' ? PERCENT_FULL : undefined);
  return new Map(members.map(m => [m.memberId, parts.get(m.memberId) ?? 0]));
}

/**
 * Splits `amount` (whole fils) by weight: everyone gets the rounded-down part, then the fils left over go one each to the
 * largest remainders (ties: list order). `total` defaults to the sum of the weights. Exact integer math.
 */
export function allocate(amount: number, weights: { id: string; w: number }[], total?: number): Map<string, number> {
  const W = total ?? weights.reduce((s, x) => s + x.w, 0);
  const out = new Map<string, number>();
  if (W <= 0) {
    weights.forEach(x => out.set(x.id, 0));
    return out;
  }
  let given = 0;
  const rems: { id: string; r: number; i: number }[] = [];
  weights.forEach((x, i) => {
    const p = Math.floor((amount * x.w) / W);
    out.set(x.id, p);
    given += p;
    if (x.w > 0) rems.push({ id: x.id, r: (amount * x.w) % W, i });
  });
  rems.sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; k < amount - given && rems.length; k++) {
    const t = rems[k % rems.length];
    out.set(t.id, out.get(t.id)! + 1);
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

// ---------- Percent boxes that balance themselves ----------

/**
 * One person's percent box. `fixed` = what they typed (hundredths); null = automatic: the automatic boxes share what the
 * typed ones leave, evenly. `seq` = order of typing (1 = typed first), null when automatic.
 */
export interface PercentRow {
  memberId: string;
  fixed: number | null;
  seq: number | null;
}

/**
 * The percent each person ends up with; always adds up to 100 (when there is anyone).
 * Automatic boxes share 100 − typed evenly; leftover hundredths go one each to the first automatic ones (16.67, 16.67, 16.66).
 * If every box is typed and they do not add up to 100, the last one is treated as automatic.
 */
export function resolvePercents(rows: PercentRow[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!rows.length) return out;
  let autos = rows.filter(r => r.fixed == null);
  const typedSum = rows.reduce((s, r) => s + (r.fixed ?? 0), 0);
  if (!autos.length && typedSum !== PERCENT_FULL) autos = [rows[rows.length - 1]];
  const isAuto = new Set(autos.map(r => r.memberId));
  let left = PERCENT_FULL;
  for (const r of rows) {
    if (isAuto.has(r.memberId)) continue;
    const v = Math.max(0, Math.min(r.fixed ?? 0, left));
    out.set(r.memberId, v);
    left -= v;
  }
  if (autos.length) {
    const each = Math.floor(left / autos.length);
    const extra = left - each * autos.length;
    autos.forEach((r, i) => out.set(r.memberId, each + (i < extra ? 1 : 0)));
  }
  return out;
}

/**
 * Someone typed a percent (null = cleared the box: back to automatic). The box keeps what was typed, capped so the total
 * stays at most 100. At least one box always stays automatic: when the last automatic one is typed in, the box typed
 * first goes back to automatic and takes what is left.
 */
export function setPercent(rows: PercentRow[], memberId: string, value: number | null): PercentRow[] {
  if (rows.length <= 1) return rows.map(r => ({ ...r, fixed: null, seq: null }));
  const nextSeq = rows.reduce((m, r) => Math.max(m, r.seq ?? 0), 0) + 1;
  let list = rows.map(r =>
    r.memberId !== memberId ? { ...r } : value == null ? { ...r, fixed: null, seq: null } : { ...r, fixed: Math.max(0, value), seq: nextSeq },
  );
  if (!list.some(r => r.fixed == null)) {
    const first = list
      .filter(r => r.memberId !== memberId)
      .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))[0];
    list = list.map(r => (r.memberId === first.memberId ? { ...r, fixed: null, seq: null } : r));
  }
  const others = list.reduce((s, r) => s + (r.memberId !== memberId ? r.fixed ?? 0 : 0), 0);
  return list.map(r => (r.memberId === memberId && r.fixed != null ? { ...r, fixed: Math.min(r.fixed, Math.max(0, PERCENT_FULL - others)) } : r));
}

/** Everyone back to automatic (even split). */
export const evenPercents = (rows: PercentRow[]): PercentRow[] => rows.map(r => ({ ...r, fixed: null, seq: null }));

/** Boxes from saved final values (all typed, in order, the last one automatic), e.g. to edit an old expense. */
export function percentRowsFromValues(values: { memberId: string; value: number | null }[]): PercentRow[] {
  return values.map((v, i) => ({
    memberId: v.memberId,
    fixed: i === values.length - 1 ? null : v.value ?? 0,
    seq: i === values.length - 1 ? null : i + 1,
  }));
}

// ---------- Group split ----------

/** How a group shares its costs, per member: percent boxes, and whose share they pay (Shares). */
export interface GroupSplitMember {
  memberId: string;
  pct: number | null;
  pctSeq: number | null;
  /** Shares: their share is paid by this member. */
  coveredBy: string | null;
}

// ---------- Shares: "whose share are you paying?" ----------

/**
 * Shares come from who pays for whom: everyone has 1 share; a person whose share someone else pays has 0 and that
 * payer has one more. `covers` = person -> who pays their share. A cover pointing outside `ids`, at the person
 * themselves, or at someone whose own share is paid by another is ignored.
 */
export function sharesFromCovers(ids: string[], covers: Record<string, string | null | undefined>): Map<string, number> {
  const valid = cleanCovers(ids, covers);
  const out = new Map(ids.map(id => [id, 1]));
  for (const [who, by] of Object.entries(valid)) {
    out.set(who, 0);
    out.set(by, (out.get(by) ?? 1) + 1);
  }
  return out;
}

/** Only the covers that make sense for these people (see `sharesFromCovers`). */
export function cleanCovers(ids: string[], covers: Record<string, string | null | undefined>): Record<string, string> {
  const set = new Set(ids);
  const ok: Record<string, string> = {};
  for (const id of ids) {
    const by = covers[id];
    if (by && by !== id && set.has(by)) ok[id] = by;
  }
  const out: Record<string, string> = {};
  for (const [id, by] of Object.entries(ok)) if (!ok[by]) out[id] = by;
  return out;
}

/**
 * Percent with no box typed is an even split: count it as Equal, so 90 between 3 is 30 / 30 / 30, not 30.02 / 29.99 / 29.99.
 */
export function moneyMode(mode: SplitMode, typedPercents: number): SplitMode {
  return mode === 'percent' && typedPercents === 0 ? 'equal' : mode;
}

/** The split inputs for an expense that follows the group split: everyone in the group shares it. */
export function groupSplitInputs(mode: SplitMode, members: GroupSplitMember[]): SplitInput[] {
  if (mode === 'equal') return members.map(m => ({ memberId: m.memberId }));
  if (mode === 'shares') {
    const ids = members.map(m => m.memberId);
    const covers = cleanCovers(ids, Object.fromEntries(members.map(m => [m.memberId, m.coveredBy])));
    const sh = sharesFromCovers(ids, covers);
    return members.map(m => ({ memberId: m.memberId, value: sh.get(m.memberId) ?? 1, coveredBy: covers[m.memberId] ?? null }));
  }
  const p = resolvePercents(members.map(m => ({ memberId: m.memberId, fixed: m.pct, seq: m.pctSeq })));
  return members.map(m => ({ memberId: m.memberId, value: p.get(m.memberId) ?? 0 }));
}
