import { Executor, query } from './database';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';
import { formatPlain } from '../utils/money';

// ---------- Logs: what happened (added / edited / deleted), newest first ----------
//
// Written in the same transaction as the change. Each row keeps a copy of the names and amount, so a
// deleted entry still reads well. Table: `logs` (database.ts, v9).

export type LogAction = 'added' | 'edited' | 'deleted';
export type LogWhat =
  | 'cash_in'
  | 'cash_out'
  | 'cash_added'
  | 'cash_removed'
  | 'spend'
  | 'returned'
  | 'deposit'
  | 'withdraw'
  | 'opening'
  | 'loan'
  | 'payment'
  | 'book'
  | 'perse'
  | 'dutch_group'
  | 'dutch_expense'
  | 'dutch_payment';

export interface LogRow {
  id: string;
  at: string;
  action: LogAction;
  what: LogWhat;
  placeKind: 'book' | 'petty' | 'bank' | 'kank' | 'dutch' | null;
  placeId: string | null;
  placeName: string | null;
  type: 'in' | 'out' | null;
  amount: number | null;
  oldAmount: number | null;
  category: string | null;
  note: string | null;
  detail: string | null;
  refId: string | null;
  refAt: string | null;
}

export type NewLog = Omit<LogRow, 'id' | 'at' | 'oldAmount' | 'detail' | 'category' | 'note' | 'refAt' | 'type' | 'amount'> &
  Partial<Pick<LogRow, 'oldAmount' | 'detail' | 'category' | 'note' | 'refAt' | 'type' | 'amount'>>;

export async function writeLog(tx: Executor, l: NewLog): Promise<void> {
  await tx.execute(
    `INSERT INTO logs (id, at, action, what, place_kind, place_id, place_name, type, amount, old_amount, category, note, detail, ref_id, ref_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uuid(),
      nowISO(),
      l.action,
      l.what,
      l.placeKind ?? null,
      l.placeId ?? null,
      l.placeName ?? null,
      l.type ?? null,
      l.amount ?? null,
      l.oldAmount ?? null,
      l.category ?? null,
      l.note ?? null,
      l.detail ?? null,
      l.refId ?? null,
      l.refAt ?? null,
    ],
  );
}

/** One entry as the log sees it (names joined in). */
interface EntrySnap {
  id: string;
  ledger_kind: 'book' | 'petty';
  ledger_id: string;
  type: 'in' | 'out';
  amount: number;
  source: string | null;
  note: string | null;
  at: string;
  place_name: string | null;
  c_name: string | null;
  sc_name: string | null;
  pe_name: string | null;
  f_name: string | null;
}

export async function entrySnap(tx: Executor, id: string): Promise<EntrySnap | null> {
  const r = await tx.execute(
    `SELECT e.id, e.ledger_kind, e.ledger_id, e.type, e.amount, e.source, e.note, e.at,
            COALESCE(b.name, p.name) AS place_name, c.name AS c_name, sc.name AS sc_name, pe.name AS pe_name, f.name AS f_name
     FROM entries e
     LEFT JOIN books b ON e.ledger_kind = 'book' AND b.id = e.ledger_id
     LEFT JOIN petty_wallets p ON e.ledger_kind = 'petty' AND p.id = e.ledger_id
     LEFT JOIN categories c ON c.id = e.category_id
     LEFT JOIN subcategories sc ON sc.id = e.subcategory_id
     LEFT JOIN kank_people pe ON pe.id = e.person_id
     LEFT JOIN firms f ON f.id = e.firm_id
     WHERE e.id = ?`,
    [id],
  );
  const row = r.rows?.[0];
  return row ? ({ ...row, amount: Number(row.amount) } as EntrySnap) : null;
}

function entryWhat(e: EntrySnap): LogWhat {
  if (e.ledger_kind === 'book') return e.type === 'in' ? 'cash_in' : 'cash_out';
  if (e.source === 'return') return 'returned';
  if (e.type === 'in') return 'cash_added';
  return e.source ? 'cash_removed' : 'spend';
}

const catText = (e: EntrySnap) => (e.c_name ? (e.sc_name ? `${e.c_name} › ${e.sc_name}` : e.c_name) : null);

export async function logEntry(
  tx: Executor,
  e: EntrySnap,
  action: LogAction,
  extra: { oldAmount?: number | null; detail?: string | null } = {},
): Promise<void> {
  await writeLog(tx, {
    action,
    what: entryWhat(e),
    placeKind: e.ledger_kind,
    placeId: e.ledger_id,
    placeName: e.place_name,
    type: e.type,
    amount: e.amount,
    category: catText(e),
    note: e.note,
    refId: e.id,
    refAt: e.at,
    ...extra,
  });
}

/** Logs an edit: what changed between `before` and `after`. Nothing is written if nothing changed. */
export async function logEntryEdit(tx: Executor, before: EntrySnap, after: EntrySnap): Promise<void> {
  const changes: string[] = [];
  const diff = (label: string, a: string | null, b: string | null) => {
    if ((a ?? '') !== (b ?? '')) changes.push(`${label}: ${a || 'none'} → ${b || 'none'}`);
  };
  diff('Category', catText(before), catText(after));
  diff('Person', before.pe_name, after.pe_name);
  diff('Firm', before.f_name, after.f_name);
  if ((before.note ?? '') !== (after.note ?? '')) changes.push('Note changed');
  const amountChanged = before.amount !== after.amount;
  if (!amountChanged && changes.length === 0) return;
  await logEntry(tx, after, 'edited', {
    oldAmount: amountChanged ? before.amount : null,
    detail: changes.length ? changes.join('\n') : null,
  });
}

export interface LogFilter {
  /** ISO times, [from, to). */
  from?: string;
  to?: string;
  /** 'main': everything but Kanks and Go Dutch (Home Logs). 'kanks': Kanks only. 'dutch': Go Dutch only. Omitted: all. */
  scope?: 'main' | 'kanks' | 'dutch';
}

const toLog = (r: any): LogRow => ({
  id: r.id,
  at: r.at,
  action: r.action,
  what: r.what,
  placeKind: r.place_kind ?? null,
  placeId: r.place_id ?? null,
  placeName: r.place_name ?? null,
  type: r.type === 'in' || r.type === 'out' ? r.type : null,
  amount: r.amount == null ? null : Number(r.amount),
  oldAmount: r.old_amount == null ? null : Number(r.old_amount),
  category: r.category ?? null,
  note: r.note ?? null,
  detail: r.detail ?? null,
  refId: r.ref_id ?? null,
  refAt: r.ref_at ?? null,
});

/** Newest first. At most 2000 lines. */
export async function listLogs(f: LogFilter = {}): Promise<LogRow[]> {
  const where: string[] = [];
  const params: any[] = [];
  if (f.from) {
    where.push('at >= ?');
    params.push(f.from);
  }
  if (f.to) {
    where.push('at < ?');
    params.push(f.to);
  }
  if (f.scope === 'kanks') where.push("place_kind = 'kank'");
  else if (f.scope === 'dutch') where.push("place_kind = 'dutch'");
  else if (f.scope === 'main') where.push("(place_kind IS NULL OR place_kind NOT IN ('kank', 'dutch'))");
  const rows = await query(
    `SELECT * FROM logs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY at DESC, rowid DESC LIMIT 2000`,
    params,
  );
  return rows.map(toLog);
}

// ---------- Text for the Logs page ----------

export const LOG_WHAT_LABEL: Record<LogWhat, string> = {
  cash_in: 'Cash in',
  cash_out: 'Cash out',
  cash_added: 'Cash added',
  cash_removed: 'Cash removed',
  spend: 'Spend',
  returned: 'Returned',
  deposit: 'Bank deposit',
  withdraw: 'Bank withdrawal',
  opening: 'Opening balance',
  loan: 'Dues loan',
  payment: 'Dues payment',
  book: 'Book',
  perse: 'Wallet',
  dutch_group: 'Go Dutch group',
  dutch_expense: 'Go Dutch expense',
  dutch_payment: 'Go Dutch payment',
};

/** Everything a search can match on one log line. */
export function logSearchText(l: LogRow): string {
  return [
    LOG_WHAT_LABEL[l.what],
    l.action,
    l.placeName,
    l.category,
    l.note,
    l.detail,
    l.amount != null ? formatPlain(l.amount) : null,
    l.oldAmount != null ? formatPlain(l.oldAmount) : null,
  ]
    .filter(Boolean)
    .join(' ');
}
