/**
 * Go Dutch: groups of people sharing costs (a trip, a dinner, a flat…). Tables from database.ts v14.
 * Members come from the shared People list (`kank_people`), plus "Me". Balances are never stored: `getGroup`
 * works them out from expenses, splits and the settle-up payments marked as paid (dutch/calc.ts).
 * Each group has one split (Equal / Percentage / Shares, `setGroupSplit`); an expense follows it (`use_group`, worked out
 * when read, so changing the group split changes every such expense) or has its own split ("Not everyone": dutch_splits).
 * Go Dutch does not change bank / book / wallet / Dues balances. Every change is logged (place_kind 'dutch').
 */
import { Executor, query, transaction } from './database';
import { writeLog } from './logs';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';
import {
  allocate,
  cleanCovers,
  GroupSplitMember,
  groupSplitInputs,
  memberTotals,
  MemberTotals,
  moneyMode,
  settleUp,
  sharesFromCovers,
  splitAmounts,
  splitProblem,
  SplitInput,
  SplitMode,
  Transfer,
} from '../dutch/calc';

export interface DutchMember {
  id: string;
  groupId: string;
  personId: string | null;
  name: string;
  isMe: boolean;
  /** Group split: typed percent (hundredths), null = automatic. */
  pct: number | null;
  pctSeq: number | null;
  /** Group split, Shares: the member who pays this person's share. */
  coveredBy: string | null;
}

export interface DutchSplit {
  memberId: string;
  value: number | null;
  amount: number;
  /** Shares: their share is paid by this member. */
  coveredBy?: string | null;
}

export interface DutchExpense {
  id: string;
  groupId: string;
  title: string;
  amount: number;
  paidBy: string;
  /** For a group-split expense: the group's mode now. */
  mode: SplitMode;
  /** Follows the group split (everyone shares it); false = its own split. */
  useGroup: boolean;
  at: string;
  splits: DutchSplit[];
}

export interface DutchPayment {
  id: string;
  groupId: string;
  from: string;
  to: string;
  amount: number;
  at: string;
}

export interface DutchGroupDetail {
  id: string;
  name: string;
  /** How the group shares its costs. */
  splitMode: SplitMode;
  members: DutchMember[];
  /** Newest first. */
  expenses: DutchExpense[];
  payments: DutchPayment[];
  total: number;
  totals: MemberTotals[];
  /** Payments still to make, fewest possible. */
  transfers: Transfer[];
  /** Has expenses and nobody owes anything. */
  settled: boolean;
}

export interface DutchGroupSummary {
  id: string;
  name: string;
  memberCount: number;
  expenseCount: number;
  total: number;
  /** Your balance: + you get back, − you have to give. */
  myBalance: number;
  settled: boolean;
  updatedAt: string;
}

export const ME = 'Me';

const toMember = (r: any): DutchMember => ({
  id: r.id,
  groupId: r.group_id,
  personId: r.person_id ?? null,
  name: r.is_me ? ME : r.p_name ?? r.name,
  isMe: !!r.is_me,
  pct: r.pct == null ? null : Number(r.pct),
  pctSeq: r.pct_seq == null ? null : Number(r.pct_seq),
  coveredBy: r.covered_by ?? null,
});

const splitMembers = (members: DutchMember[]): GroupSplitMember[] =>
  members.map(m => ({ memberId: m.id, pct: m.pct, pctSeq: m.pctSeq, coveredBy: m.coveredBy }));

/**
 * Parts of every expense that follows the group split. Rounding is fair over the whole group: parts are worked out on the
 * running total (oldest first), so each person's total share is within 1 fil of exact, whoever paid. Every expense's parts
 * still add up to its amount. Falls back to Equal if the group split cannot be used.
 */
function groupPartsAll(
  list: { id: string; amount: number; at: string; created: string }[],
  mode: SplitMode,
  members: DutchMember[],
): Map<string, DutchSplit[]> {
  const inputs = groupSplitInputs(mode, splitMembers(members));
  const money = moneyMode(mode, members.filter(m => m.pct != null).length);
  let weights = inputs.map(i => ({ id: i.memberId, w: money === 'equal' ? 1 : Math.max(0, i.value ?? 0) }));
  if (!weights.some(w => w.w > 0)) weights = inputs.map(i => ({ id: i.memberId, w: 1 }));
  const out = new Map<string, DutchSplit[]>();
  let running = 0;
  let before = new Map<string, number>(weights.map(w => [w.id, 0]));
  for (const e of [...list].sort((a, b) => a.at.localeCompare(b.at) || a.created.localeCompare(b.created) || a.id.localeCompare(b.id))) {
    running += e.amount;
    const now = allocate(running, weights);
    out.set(
      e.id,
      inputs.map(i => ({
        memberId: i.memberId,
        value: mode === 'equal' ? null : i.value ?? 0,
        amount: (now.get(i.memberId) ?? 0) - (before.get(i.memberId) ?? 0),
        coveredBy: mode === 'shares' ? i.coveredBy ?? null : null,
      })),
    );
    before = now;
  }
  return out;
}

async function loadGroup(groupId: string) {
  const g = (await query('SELECT * FROM dutch_groups WHERE id = ?', [groupId]))[0];
  if (!g) return null;
  const members = (
    await query(
      `SELECT m.*, p.name AS p_name FROM dutch_members m LEFT JOIN kank_people p ON p.id = m.person_id
       WHERE m.group_id = ? ORDER BY m.is_me DESC, m.sort_order, m.created_at`,
      [groupId],
    )
  ).map(toMember);
  const splits = await query(
    'SELECT s.* FROM dutch_splits s JOIN dutch_expenses e ON e.id = s.expense_id WHERE e.group_id = ?',
    [groupId],
  );
  const byExpense = new Map<string, DutchSplit[]>();
  for (const s of splits) {
    const list = byExpense.get(s.expense_id) ?? [];
    list.push({
      memberId: s.member_id,
      value: s.value == null ? null : Number(s.value),
      amount: Number(s.amount),
      coveredBy: s.covered_by ?? null,
    });
    byExpense.set(s.expense_id, list);
  }
  const groupMode: SplitMode = g.split_mode ?? 'equal';
  const rows = await query('SELECT * FROM dutch_expenses WHERE group_id = ? ORDER BY at DESC, created_at DESC', [groupId]);
  const shared = groupPartsAll(
    rows
      .filter(r => Number(r.use_group ?? 0) === 1)
      .map(r => ({ id: r.id, amount: Number(r.amount), at: r.at, created: r.created_at ?? '' })),
    groupMode,
    members,
  );
  const expenses: DutchExpense[] = rows.map(r => {
    const useGroup = Number(r.use_group ?? 0) === 1;
    return {
      id: r.id,
      groupId: r.group_id,
      title: r.title,
      amount: Number(r.amount),
      paidBy: r.paid_by,
      mode: useGroup ? groupMode : r.mode,
      useGroup,
      at: r.at,
      splits: useGroup ? shared.get(r.id) ?? [] : byExpense.get(r.id) ?? [],
    };
  });
  const payments: DutchPayment[] = (
    await query('SELECT * FROM dutch_payments WHERE group_id = ? ORDER BY at DESC, created_at DESC', [groupId])
  ).map(r => ({ id: r.id, groupId: r.group_id, from: r.from_member, to: r.to_member, amount: Number(r.amount), at: r.at }));
  return { g, members, expenses, payments };
}

export async function getGroup(groupId: string): Promise<DutchGroupDetail | null> {
  const l = await loadGroup(groupId);
  if (!l) return null;
  const totals = memberTotals(
    l.members.map(m => m.id),
    l.expenses,
    l.payments,
  );
  const transfers = settleUp(totals);
  return {
    id: l.g.id,
    name: l.g.name,
    splitMode: l.g.split_mode ?? 'equal',
    members: l.members,
    expenses: l.expenses,
    payments: l.payments,
    total: l.expenses.reduce((s, e) => s + e.amount, 0),
    totals,
    transfers,
    settled: l.expenses.length > 0 && transfers.length === 0,
  };
}

/** Open groups first (most recently changed first), then settled ones. */
export async function listGroups(): Promise<DutchGroupSummary[]> {
  const groups = await query('SELECT id FROM dutch_groups');
  const out: DutchGroupSummary[] = [];
  for (const { id } of groups) {
    const d = (await getGroup(id))!;
    const me = d.members.find(m => m.isMe);
    const g = (await query('SELECT updated_at FROM dutch_groups WHERE id = ?', [id]))[0];
    out.push({
      id,
      name: d.name,
      memberCount: d.members.length,
      expenseCount: d.expenses.length,
      total: d.total,
      myBalance: d.totals.find(t => t.memberId === me?.id)?.balance ?? 0,
      settled: d.settled,
      updatedAt: g.updated_at,
    });
  }
  return out.sort((a, b) => Number(a.settled) - Number(b.settled) || b.updatedAt.localeCompare(a.updatedAt));
}

// ---------- Groups ----------

export interface MemberInput {
  /** An existing member of this group (edit). */
  id?: string;
  /** A person from People; when missing, `name` is looked up in People or added to it. */
  personId?: string | null;
  name: string;
}

const cleanName = (n: string) => n.trim().replace(/\s+/g, ' ');

async function resolvePerson(tx: Executor, m: MemberInput): Promise<{ personId: string; name: string }> {
  if (m.personId) {
    const p = (await tx.execute('SELECT id, name FROM kank_people WHERE id = ?', [m.personId])).rows?.[0] as any;
    if (p) return { personId: p.id, name: p.name };
  }
  const name = cleanName(m.name);
  if (!name) throw new Error('A member has no name');
  if (name.toLowerCase() === ME.toLowerCase()) throw new Error('"Me" is already in every group');
  const found = (await tx.execute('SELECT id, name FROM kank_people WHERE lower(name) = lower(?)', [name])).rows?.[0] as any;
  if (found) return { personId: found.id, name: found.name };
  const id = uuid();
  await tx.execute('INSERT INTO kank_people (id, name, phone, note, created_at) VALUES (?, ?, NULL, NULL, ?)', [id, name, nowISO()]);
  return { personId: id, name };
}

async function touch(tx: Executor, groupId: string) {
  await tx.execute('UPDATE dutch_groups SET updated_at = ? WHERE id = ?', [nowISO(), groupId]);
}

async function groupName(tx: Executor, groupId: string): Promise<string> {
  return ((await tx.execute('SELECT name FROM dutch_groups WHERE id = ?', [groupId])).rows?.[0] as any)?.name ?? '';
}

/** Adds the members not in the group yet; returns the names added. */
async function addMembers(tx: Executor, groupId: string, members: MemberInput[]): Promise<string[]> {
  const have = new Set(
    ((await tx.execute('SELECT person_id FROM dutch_members WHERE group_id = ? AND person_id IS NOT NULL', [groupId])).rows ?? []).map(
      (r: any) => r.person_id,
    ),
  );
  const max = Number(((await tx.execute('SELECT COALESCE(MAX(sort_order), 0) AS m FROM dutch_members WHERE group_id = ?', [groupId])).rows?.[0] as any)?.m ?? 0);
  const added: string[] = [];
  let order = max;
  for (const m of members) {
    if (m.id) continue;
    const p = await resolvePerson(tx, m);
    if (have.has(p.personId)) continue;
    have.add(p.personId);
    await tx.execute(
      'INSERT INTO dutch_members (id, group_id, person_id, name, is_me, sort_order, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
      [uuid(), groupId, p.personId, p.name, ++order, nowISO()],
    );
    added.push(p.name);
  }
  return added;
}

/** A new group. "Me" is always a member. */
export async function createGroup(input: { name: string; members: MemberInput[] }): Promise<string> {
  const name = cleanName(input.name);
  if (!name) throw new Error('Give the group a name');
  const id = uuid();
  await transaction(async tx => {
    const now = nowISO();
    await tx.execute('INSERT INTO dutch_groups (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [id, name, now, now]);
    await tx.execute(
      'INSERT INTO dutch_members (id, group_id, person_id, name, is_me, sort_order, created_at) VALUES (?, ?, NULL, ?, 1, 0, ?)',
      [uuid(), id, ME, now],
    );
    const added = await addMembers(tx, id, input.members);
    await writeLog(tx, {
      action: 'added',
      what: 'dutch_group',
      placeKind: 'dutch',
      placeId: id,
      placeName: name,
      refId: id,
      detail: `Members: ${[ME, ...added].join(', ')}`,
    });
  });
  return id;
}

/**
 * New name and member list. Members left out are removed, unless they are in an expense or payment (refused).
 * "Me" always stays.
 */
export async function updateGroup(groupId: string, input: { name: string; members: MemberInput[] }): Promise<void> {
  const name = cleanName(input.name);
  if (!name) throw new Error('Give the group a name');
  await transaction(async tx => {
    const before = await groupName(tx, groupId);
    if (!before) throw new Error('Group not found');
    const keep = new Set(input.members.filter(m => m.id).map(m => m.id));
    const current = ((await tx.execute(
      `SELECT m.*, p.name AS p_name FROM dutch_members m LEFT JOIN kank_people p ON p.id = m.person_id WHERE m.group_id = ?`,
      [groupId],
    )).rows ?? []).map(toMember);
    const removed: string[] = [];
    for (const m of current) {
      if (m.isMe || keep.has(m.id)) continue;
      if (await memberUsed(tx, m.id)) throw new Error(`${m.name} is in expenses or payments of this group, so cannot be removed`);
      await tx.execute('DELETE FROM dutch_members WHERE id = ?', [m.id]);
      await tx.execute('UPDATE dutch_members SET covered_by = NULL WHERE covered_by = ?', [m.id]);
      removed.push(m.name);
    }
    const added = await addMembers(tx, groupId, input.members);
    await tx.execute('UPDATE dutch_groups SET name = ?, updated_at = ? WHERE id = ?', [name, nowISO(), groupId]);
    const detail = [
      before !== name ? `Name: ${before} → ${name}` : null,
      added.length ? `Added: ${added.join(', ')}` : null,
      removed.length ? `Removed: ${removed.join(', ')}` : null,
    ].filter(Boolean);
    if (detail.length) {
      await writeLog(tx, {
        action: 'edited',
        what: 'dutch_group',
        placeKind: 'dutch',
        placeId: groupId,
        placeName: name,
        refId: groupId,
        detail: detail.join('\n'),
      });
    }
  });
}

async function memberUsed(tx: Executor, memberId: string): Promise<boolean> {
  const r = (await tx.execute(
    `SELECT (SELECT COUNT(*) FROM dutch_expenses WHERE paid_by = ?) + (SELECT COUNT(*) FROM dutch_splits WHERE member_id = ?)
          + (SELECT COUNT(*) FROM dutch_payments WHERE from_member = ? OR to_member = ?)
          + (SELECT COUNT(*) FROM dutch_expenses e JOIN dutch_members m ON m.group_id = e.group_id
             WHERE m.id = ? AND e.use_group = 1) AS n`,
    [memberId, memberId, memberId, memberId, memberId],
  )).rows?.[0] as any;
  return Number(r?.n ?? 0) > 0;
}

/** Deletes the group with its expenses and payments. */
export async function deleteGroup(groupId: string): Promise<void> {
  await transaction(async tx => {
    const name = await groupName(tx, groupId);
    if (!name) return;
    const total = Number(((await tx.execute('SELECT COALESCE(SUM(amount), 0) AS t FROM dutch_expenses WHERE group_id = ?', [groupId])).rows?.[0] as any)?.t ?? 0);
    await tx.execute('DELETE FROM dutch_splits WHERE expense_id IN (SELECT id FROM dutch_expenses WHERE group_id = ?)', [groupId]);
    await tx.execute('DELETE FROM dutch_expenses WHERE group_id = ?', [groupId]);
    await tx.execute('DELETE FROM dutch_payments WHERE group_id = ?', [groupId]);
    await tx.execute('DELETE FROM dutch_members WHERE group_id = ?', [groupId]);
    await tx.execute('DELETE FROM dutch_groups WHERE id = ?', [groupId]);
    await writeLog(tx, {
      action: 'deleted',
      what: 'dutch_group',
      placeKind: 'dutch',
      placeId: groupId,
      placeName: name,
      refId: groupId,
      amount: total || null,
    });
  });
}

// ---------- Expenses ----------

export interface ExpenseInput {
  groupId: string;
  title: string;
  amount: number;
  paidBy: string;
  at: string;
  /** Follow the group split: everyone in the group shares it; `mode` / `members` are not used. */
  useGroup?: boolean;
  /** Own split ("Not everyone"). */
  mode?: SplitMode;
  /** The members sharing it (own split); value = percent (hundredths) or shares. */
  members?: SplitInput[];
}

async function checkBasics(tx: Executor, input: ExpenseInput) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter an amount');
  if (!input.title.trim()) throw new Error('Give the expense a title');
  await checkMembers(tx, input.groupId, [input.paidBy]);
}

async function checkMembers(tx: Executor, groupId: string, ids: string[]) {
  const rows = (await tx.execute('SELECT id FROM dutch_members WHERE group_id = ?', [groupId])).rows ?? [];
  const ok = new Set(rows.map((r: any) => r.id));
  if (ids.some(id => !ok.has(id))) throw new Error('Someone in this expense is not in the group');
}

/** Own split: saves the parts. Group split: removes any saved parts (worked out when read). */
async function writeSplits(tx: Executor, expenseId: string, input: ExpenseInput) {
  await checkBasics(tx, input);
  await tx.execute('DELETE FROM dutch_splits WHERE expense_id = ?', [expenseId]);
  if (input.useGroup) return;
  const mode = input.mode ?? 'equal';
  let members = input.members ?? [];
  // Shares with "whose share are you paying?": the numbers come from who pays for whom.
  if (mode === 'shares' && members.some(m => m.coveredBy)) {
    const ids = members.map(m => m.memberId);
    const covers = cleanCovers(ids, Object.fromEntries(members.map(m => [m.memberId, m.coveredBy])));
    const sh = sharesFromCovers(ids, covers);
    members = members.map(m => ({ memberId: m.memberId, value: sh.get(m.memberId) ?? 1, coveredBy: covers[m.memberId] ?? null }));
  }
  const problem = splitProblem(input.amount, mode, members);
  if (problem) throw new Error(problem);
  await checkMembers(tx, input.groupId, members.map(m => m.memberId));
  const parts = splitAmounts(input.amount, mode, members, input.paidBy)!;
  for (const m of members) {
    await tx.execute('INSERT INTO dutch_splits (id, expense_id, member_id, value, amount, covered_by) VALUES (?, ?, ?, ?, ?, ?)', [
      uuid(),
      expenseId,
      m.memberId,
      mode === 'equal' ? null : m.value ?? 0,
      parts.get(m.memberId) ?? 0,
      mode === 'shares' ? m.coveredBy ?? null : null,
    ]);
  }
}

async function memberName(tx: Executor, memberId: string): Promise<string> {
  const r = (await tx.execute(
    'SELECT m.name, m.is_me, p.name AS p_name FROM dutch_members m LEFT JOIN kank_people p ON p.id = m.person_id WHERE m.id = ?',
    [memberId],
  )).rows?.[0] as any;
  return r ? (r.is_me ? ME : r.p_name ?? r.name) : '?';
}

const MODE_LABEL: Record<SplitMode, string> = { equal: 'Equal', percent: 'Percentage', shares: 'Shares' };

const splitLabel = (input: ExpenseInput) =>
  input.useGroup ? 'Group split' : `${MODE_LABEL[input.mode ?? 'equal']} between ${(input.members ?? []).length}`;

const storedMode = (input: ExpenseInput): SplitMode => (input.useGroup ? 'equal' : input.mode ?? 'equal');

export async function addExpense(input: ExpenseInput): Promise<string> {
  const id = uuid();
  await transaction(async tx => {
    const now = nowISO();
    await tx.execute(
      `INSERT INTO dutch_expenses (id, group_id, title, amount, paid_by, mode, use_group, at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.groupId, input.title.trim(), input.amount, input.paidBy, storedMode(input), input.useGroup ? 1 : 0, input.at, now, now],
    );
    await writeSplits(tx, id, input);
    await touch(tx, input.groupId);
    await writeLog(tx, {
      action: 'added',
      what: 'dutch_expense',
      placeKind: 'dutch',
      placeId: input.groupId,
      placeName: await groupName(tx, input.groupId),
      amount: input.amount,
      note: input.title.trim(),
      detail: `Paid by ${await memberName(tx, input.paidBy)} · ${splitLabel(input)}`,
      refId: id,
      refAt: input.at,
    });
  });
  return id;
}

export async function getExpense(id: string): Promise<DutchExpense | null> {
  const r = (await query('SELECT group_id FROM dutch_expenses WHERE id = ?', [id]))[0];
  if (!r) return null;
  return (await loadGroup(r.group_id))?.expenses.find(e => e.id === id) ?? null;
}

/**
 * Sets how the group shares its costs. Every expense that follows the group split is worked out again with it.
 * Members not given keep their values.
 */
export async function setGroupSplit(groupId: string, mode: SplitMode, members: GroupSplitMember[]): Promise<void> {
  if (members.some(m => (m.pct ?? 0) < 0)) throw new Error('Percent cannot be below 0');
  const ids = members.map(m => m.memberId);
  const covers = cleanCovers(ids, Object.fromEntries(members.map(m => [m.memberId, m.coveredBy])));
  if (members.some(m => m.coveredBy && covers[m.memberId] !== m.coveredBy)) throw new Error('Someone pays for a person who pays for others');
  await transaction(async tx => {
    const name = await groupName(tx, groupId);
    if (!name) throw new Error('Group not found');
    const before: SplitMode = ((await tx.execute('SELECT split_mode FROM dutch_groups WHERE id = ?', [groupId])).rows?.[0] as any)?.split_mode ?? 'equal';
    await checkMembers(tx, groupId, members.map(m => m.memberId));
    for (const m of members) {
      await tx.execute('UPDATE dutch_members SET pct = ?, pct_seq = ?, covered_by = ? WHERE id = ?', [
        m.pct,
        m.pct == null ? null : m.pctSeq,
        m.coveredBy ?? null,
        m.memberId,
      ]);
    }
    await tx.execute('UPDATE dutch_groups SET split_mode = ?, updated_at = ? WHERE id = ?', [mode, nowISO(), groupId]);
    await writeLog(tx, {
      action: 'edited',
      what: 'dutch_group',
      placeKind: 'dutch',
      placeId: groupId,
      placeName: name,
      refId: groupId,
      detail: before !== mode ? `Split: ${MODE_LABEL[before]} → ${MODE_LABEL[mode]}` : `Split (${MODE_LABEL[mode]}) changed`,
    });
  });
}

export async function updateExpense(id: string, input: ExpenseInput): Promise<void> {
  const before = await getExpense(id);
  if (!before) throw new Error('Expense not found');
  await transaction(async tx => {
    await tx.execute('UPDATE dutch_expenses SET title = ?, amount = ?, paid_by = ?, mode = ?, use_group = ?, at = ?, updated_at = ? WHERE id = ?', [
      input.title.trim(),
      input.amount,
      input.paidBy,
      storedMode(input),
      input.useGroup ? 1 : 0,
      input.at,
      nowISO(),
      id,
    ]);
    await writeSplits(tx, id, { ...input, groupId: before.groupId });
    await touch(tx, before.groupId);
    const changes = [
      before.title !== input.title.trim() ? `Title: ${before.title} → ${input.title.trim()}` : null,
      before.paidBy !== input.paidBy ? `Paid by: ${await memberName(tx, before.paidBy)} → ${await memberName(tx, input.paidBy)}` : null,
      before.useGroup !== !!input.useGroup || (!input.useGroup && before.mode !== input.mode)
        ? `Split: ${before.useGroup ? 'Group split' : MODE_LABEL[before.mode]} → ${splitLabel(input)}`
        : null,
    ].filter(Boolean);
    await writeLog(tx, {
      action: 'edited',
      what: 'dutch_expense',
      placeKind: 'dutch',
      placeId: before.groupId,
      placeName: await groupName(tx, before.groupId),
      amount: input.amount,
      oldAmount: before.amount !== input.amount ? before.amount : null,
      note: input.title.trim(),
      detail: changes.length ? changes.join('\n') : null,
      refId: id,
      refAt: input.at,
    });
  });
}

export async function deleteExpense(id: string): Promise<void> {
  const e = await getExpense(id);
  if (!e) return;
  await transaction(async tx => {
    await tx.execute('DELETE FROM dutch_splits WHERE expense_id = ?', [id]);
    await tx.execute('DELETE FROM dutch_expenses WHERE id = ?', [id]);
    await touch(tx, e.groupId);
    await writeLog(tx, {
      action: 'deleted',
      what: 'dutch_expense',
      placeKind: 'dutch',
      placeId: e.groupId,
      placeName: await groupName(tx, e.groupId),
      amount: e.amount,
      note: e.title,
      refId: id,
      refAt: e.at,
    });
  });
}

// ---------- Settle-up payments ----------

/** "Mark as paid": `from` gave `to` this amount. */
export async function addPayment(groupId: string, from: string, to: string, amount: number, at = nowISO()): Promise<string> {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Enter an amount');
  if (from === to) throw new Error('Pick two different people');
  const id = uuid();
  await transaction(async tx => {
    await checkMembers(tx, groupId, [from, to]);
    await tx.execute('INSERT INTO dutch_payments (id, group_id, from_member, to_member, amount, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id,
      groupId,
      from,
      to,
      amount,
      at,
      nowISO(),
    ]);
    await touch(tx, groupId);
    await writeLog(tx, {
      action: 'added',
      what: 'dutch_payment',
      placeKind: 'dutch',
      placeId: groupId,
      placeName: await groupName(tx, groupId),
      amount,
      note: `${await memberName(tx, from)} paid ${await memberName(tx, to)}`,
      refId: id,
      refAt: at,
    });
  });
  return id;
}

/** Undo a "Mark as paid". */
export async function deletePayment(id: string): Promise<void> {
  const p = (await query('SELECT * FROM dutch_payments WHERE id = ?', [id]))[0];
  if (!p) return;
  await transaction(async tx => {
    await tx.execute('DELETE FROM dutch_payments WHERE id = ?', [id]);
    await touch(tx, p.group_id);
    await writeLog(tx, {
      action: 'deleted',
      what: 'dutch_payment',
      placeKind: 'dutch',
      placeId: p.group_id,
      placeName: await groupName(tx, p.group_id),
      amount: Number(p.amount),
      note: `${await memberName(tx, p.from_member)} paid ${await memberName(tx, p.to_member)}`,
      refId: id,
      refAt: p.at,
    });
  });
}
