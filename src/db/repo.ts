import {
  backfillLogs,
  renamePerseToWallet,
  CategoryKind,
  Executor,
  MAIN_BANK_ID,
  PETTY_CATEGORY_ID,
  PRIVATE_PETTY_ID,
  query,
  run,
  seedDefaults,
  transaction,
} from './database';
import { uuid } from '../utils/id';
import { formatDate, nowISO, startOfDay } from '../utils/date';
import { formatPlain } from '../utils/money';
import { entrySnap, logEntry, logEntryEdit, writeLog } from './logs';

// ---------- Types ----------

export type EntryType = 'in' | 'out';
export type LedgerKind = 'book' | 'petty';

export interface LedgerRef {
  kind: LedgerKind;
  id: string;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: CategoryKind;
  isDefault: boolean;
  isSystem: boolean;
  hidden: boolean;
  sortOrder: number;
}

export interface Entry {
  id: string;
  ledgerKind: LedgerKind;
  ledgerId: string;
  type: EntryType;
  amount: number;
  categoryId: string | null;
  note: string | null;
  at: string;
  /**
   * Perse only. Cash added: 'bank' = taken from the main account, 'other' = from elsewhere.
   * Cash removed (a Perse cash-out that is not a spend): 'bank' = back to the main account, 'other' = elsewhere.
   * A spend has no source (null). Money back for a returned spend: 'return' (with returnOf).
   */
  source: 'bank' | 'other' | 'return' | null;
  /** A "Returned" entry (Perse cash in, source 'return'): the spend it gives money back for. */
  returnOf: string | null;
  /** The row on the other side of a Perse funding (book entry / bank txn / petty entry). */
  linkId: string | null;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  /** A person from the People manager (kank_people). */
  personId: string | null;
  personName: string | null;
  firmId: string | null;
  firmName: string | null;
}

export interface Subcategory {
  id: string;
  categoryId: string;
  name: string;
  sortOrder: number;
}

export interface LedgerSummary {
  /** Cash in; for a Perse only cash added (money back from returns is taken off totalOut instead). */
  totalIn: number;
  /** Cash out; for a Perse only spends, less what was returned (cash removed is in `removed`). */
  totalOut: number;
  /** Perse: cash taken back out (Remove cash). Always 0 for a book. */
  removed: number;
  balance: number;
  count: number;
  outToday: number;
}

export interface Book {
  id: string;
  name: string;
  createdAt: string;
  totalIn: number;
  totalOut: number;
  balance: number;
  count: number;
  pettyId: string;
  pettyBalance: number;
  /** Last time an entry of the book (or of its Perse) was added or edited; the book's creation if none. */
  lastAt: string;
}

export interface PettyWallet {
  id: string;
  name: string;
  bookId: string | null;
  bookName: string | null;
}

export interface Bank {
  id: string;
  name: string;
  balance: number;
  isSetup: boolean;
}

export interface BankActivity {
  id: string;
  /** 'bank' = deposit / withdrawal / opening / private petty funding, 'book' = an entry in a book */
  src: 'bank' | 'book';
  type: EntryType;
  kind: string | null;
  amount: number;
  note: string | null;
  at: string;
  bookId: string | null;
  bookName: string | null;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  /** For a withdrawal that funded an independent Perse */
  pettyId: string | null;
  pettyName: string | null;
}

export interface BreakdownRow {
  categoryId: string | null;
  name: string;
  icon: string;
  color: string;
  total: number;
  count: number;
}

// ---------- Mappers ----------

const toCategory = (r: any): Category => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  color: r.color,
  kind: r.kind === 'in' ? 'in' : 'out',
  isDefault: !!r.is_default,
  isSystem: !!r.is_system,
  hidden: !!r.hidden,
  sortOrder: Number(r.sort_order ?? 0),
});

export const toEntry = (r: any): Entry => ({
  id: r.id,
  ledgerKind: r.ledger_kind,
  ledgerId: r.ledger_id,
  type: r.type === 'in' ? 'in' : 'out',
  amount: Number(r.amount),
  categoryId: r.category_id ?? null,
  note: r.note ?? null,
  at: r.at,
  source: r.source ?? null,
  linkId: r.link_id ?? null,
  returnOf: r.return_of ?? null,
  categoryName: r.c_name ?? null,
  categoryIcon: r.c_icon ?? null,
  categoryColor: r.c_color ?? null,
  subcategoryId: r.subcategory_id ?? null,
  subcategoryName: r.sc_name ?? null,
  personId: r.person_id ?? null,
  personName: r.pe_name ?? null,
  firmId: r.firm_id ?? null,
  firmName: r.f_name ?? null,
});

const toSubcategory = (r: any): Subcategory => ({
  id: r.id,
  categoryId: r.category_id,
  name: r.name,
  sortOrder: Number(r.sort_order ?? 0),
});

/** SQL: not money back from a return. */
const NOT_RETURN = "COALESCE(source, '') != 'return'";

const signed = (alias = '') => `COALESCE(SUM(CASE ${alias}type WHEN 'in' THEN ${alias}amount ELSE -${alias}amount END), 0)`;

async function one(sql: string, params: any[] = []): Promise<any> {
  const rows = await query(sql, params);
  return rows[0] ?? {};
}

// ---------- Meta ----------

export async function getMeta(key: string): Promise<string | null> {
  const rows = await query('SELECT value FROM meta WHERE key = ?', [key]);
  return rows[0]?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, value]);
}

export async function getCurrency(): Promise<string> {
  return (await getMeta('currency')) || 'AED';
}

// ---------- Bank ----------

export async function getBank(id = MAIN_BANK_ID): Promise<Bank> {
  const acc = await one('SELECT * FROM bank_accounts WHERE id = ?', [id]);
  const a = await one(`SELECT ${signed()} AS s FROM bank_txns WHERE account_id = ?`, [id]);
  const b = await one(
    `SELECT ${signed('e.')} AS s FROM entries e JOIN books b ON b.id = e.ledger_id
     WHERE e.ledger_kind = 'book' AND b.account_id = ?`,
    [id],
  );
  return {
    id,
    name: acc.name ?? 'Main account',
    balance: Number(a.s ?? 0) + Number(b.s ?? 0),
    isSetup: (await getMeta('bank_setup')) === '1',
  };
}

/** First run: name the bank account and record the amount already in it. */
export async function setupBank(input: { name: string; amount: number }): Promise<void> {
  const now = nowISO();
  await transaction(async tx => {
    await tx.execute('INSERT OR IGNORE INTO bank_accounts (id, name, created_at) VALUES (?, ?, ?)', [
      MAIN_BANK_ID,
      'Main account',
      now,
    ]);
    await tx.execute('UPDATE bank_accounts SET name = ? WHERE id = ?', [input.name.trim() || 'Main account', MAIN_BANK_ID]);
    if (input.amount > 0) {
      const tid = uuid();
      await tx.execute(
        `INSERT INTO bank_txns (id, account_id, type, kind, amount, note, at, link_id, created_at)
         VALUES (?, ?, 'in', 'opening', ?, 'Opening balance', ?, NULL, ?)`,
        [tid, MAIN_BANK_ID, input.amount, now, now],
      );
      await writeLog(tx, {
        action: 'added',
        what: 'opening',
        placeKind: 'bank',
        placeId: MAIN_BANK_ID,
        placeName: input.name.trim() || 'Main account',
        type: 'in',
        amount: input.amount,
        refId: tid,
        refAt: now,
      });
    }
    await tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('bank_setup', '1')");
  });
}

export async function renameBank(name: string): Promise<void> {
  await run('UPDATE bank_accounts SET name = ? WHERE id = ?', [name.trim() || 'Main account', MAIN_BANK_ID]);
}

/** Direct deposit / withdrawal on the bank (not through a book). */
export async function addBankTxn(input: { type: EntryType; amount: number; note?: string; at?: string }): Promise<string> {
  const now = nowISO();
  const at = input.at ?? now;
  const id = uuid();
  const note = input.note?.trim() || null;
  await transaction(async tx => {
    await tx.execute(
      `INSERT INTO bank_txns (id, account_id, type, kind, amount, note, at, link_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [id, MAIN_BANK_ID, input.type, input.type === 'in' ? 'deposit' : 'withdraw', input.amount, note, at, now],
    );
    await logBankTxn(tx, id, 'added');
  });
  return id;
}

async function logBankTxn(tx: Executor, id: string, action: 'added' | 'deleted') {
  const r = await tx.execute(
    'SELECT t.*, a.name AS acc_name FROM bank_txns t LEFT JOIN bank_accounts a ON a.id = t.account_id WHERE t.id = ?',
    [id],
  );
  const t = r.rows?.[0];
  if (!t) return;
  await writeLog(tx, {
    action,
    what: t.kind === 'opening' ? 'opening' : t.kind === 'deposit' ? 'deposit' : 'withdraw',
    placeKind: 'bank',
    placeId: t.account_id,
    placeName: t.acc_name ?? 'Main account',
    type: t.type === 'in' ? 'in' : 'out',
    amount: Number(t.amount),
    note: t.note ?? null,
    refId: t.id,
    refAt: t.at,
  });
}

/** Deleting a private Perse funding also removes the Perse-in it created. */
export async function deleteBankTxn(id: string): Promise<void> {
  await transaction(async tx => {
    const res = await tx.execute('SELECT link_id FROM bank_txns WHERE id = ?', [id]);
    const link = res.rows?.[0]?.link_id;
    const linked = link ? await entrySnap(tx, link) : null;
    if (linked) await logEntry(tx, linked, 'deleted', { detail: 'Deleted from the bank page' });
    else await logBankTxn(tx, id, 'deleted');
    if (link) await tx.execute('DELETE FROM entries WHERE id = ?', [link]);
    await tx.execute('DELETE FROM bank_txns WHERE id = ?', [id]);
  });
}

export async function listBankActivity(limit = 300): Promise<BankActivity[]> {
  const rows = await query(
    `SELECT * FROM (
       SELECT 'bank' AS src, t.id, t.type, t.kind, t.amount, t.note, t.at,
              NULL AS book_id, NULL AS book_name, NULL AS c_name, NULL AS c_icon, NULL AS c_color,
              pe.ledger_id AS petty_id, pw.name AS petty_name
       FROM bank_txns t
       LEFT JOIN entries pe ON pe.id = t.link_id
       LEFT JOIN petty_wallets pw ON pw.id = pe.ledger_id
       WHERE t.account_id = ?
       UNION ALL
       SELECT 'book' AS src, e.id, e.type, NULL AS kind, e.amount, e.note, e.at,
              b.id AS book_id, b.name AS book_name, c.name AS c_name, c.icon AS c_icon, c.color AS c_color,
              NULL AS petty_id, NULL AS petty_name
       FROM entries e JOIN books b ON b.id = e.ledger_id
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.ledger_kind = 'book' AND b.account_id = ?
     ) ORDER BY at DESC LIMIT ${Math.floor(limit)}`,
    [MAIN_BANK_ID, MAIN_BANK_ID],
  );
  return rows.map(r => ({
    id: r.id,
    src: r.src,
    type: r.type === 'in' ? 'in' : 'out',
    kind: r.kind ?? null,
    amount: Number(r.amount),
    note: r.note ?? null,
    at: r.at,
    bookId: r.book_id ?? null,
    bookName: r.book_name ?? null,
    categoryName: r.c_name ?? null,
    categoryIcon: r.c_icon ?? null,
    categoryColor: r.c_color ?? null,
    pettyId: r.petty_id ?? null,
    pettyName: r.petty_name ?? null,
  }));
}

// ---------- Books ----------

export async function listBooks(): Promise<Book[]> {
  const rows = await query(
    `SELECT b.id, b.name, b.created_at,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ledger_kind = 'book' AND ledger_id = b.id AND type = 'in') AS t_in,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ledger_kind = 'book' AND ledger_id = b.id AND type = 'out') AS t_out,
       (SELECT COUNT(*) FROM entries WHERE ledger_kind = 'book' AND ledger_id = b.id) AS cnt,
       p.id AS petty_id,
       (SELECT ${signed()} FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id) AS petty_bal,
       MAX(
         COALESCE((SELECT MAX(updated_at) FROM entries WHERE ledger_kind = 'book' AND ledger_id = b.id), b.created_at),
         COALESCE((SELECT MAX(updated_at) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id), b.created_at)
       ) AS last_at
     FROM books b LEFT JOIN petty_wallets p ON p.book_id = b.id
     WHERE b.archived = 0
     ORDER BY b.created_at`,
  );
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    totalIn: Number(r.t_in),
    totalOut: Number(r.t_out),
    balance: Number(r.t_in) - Number(r.t_out),
    count: Number(r.cnt),
    pettyId: r.petty_id,
    pettyBalance: Number(r.petty_bal ?? 0),
    lastAt: r.last_at,
  }));
}

export async function getBook(id: string): Promise<Book | null> {
  const all = await listBooks();
  return all.find(b => b.id === id) ?? null;
}

/** Every book gets its own Perse. */
export async function createBook(name: string): Promise<string> {
  const n = name.trim();
  if (!n) throw new Error('Give the book a name');
  const id = uuid();
  const now = nowISO();
  await transaction(async tx => {
    await tx.execute('INSERT INTO books (id, name, account_id, archived, created_at) VALUES (?, ?, ?, 0, ?)', [
      id,
      n,
      MAIN_BANK_ID,
      now,
    ]);
    await tx.execute('INSERT INTO petty_wallets (id, book_id, name, created_at) VALUES (?, ?, ?, ?)', [
      uuid(),
      id,
      `${n} Wallet`,
      now,
    ]);
    await writeLog(tx, { action: 'added', what: 'book', placeKind: 'book', placeId: id, placeName: n, refId: id, refAt: now });
  });
  return id;
}

export async function renameBook(id: string, name: string): Promise<void> {
  const n = name.trim();
  if (!n) throw new Error('Give the book a name');
  await transaction(async tx => {
    const old = (await tx.execute('SELECT name FROM books WHERE id = ?', [id])).rows?.[0]?.name;
    if (old != null && old !== n) {
      await writeLog(tx, {
        action: 'edited',
        what: 'book',
        placeKind: 'book',
        placeId: id,
        placeName: n,
        detail: `Name: ${old} → ${n}`,
        refId: id,
      });
    }
    await tx.execute('UPDATE books SET name = ? WHERE id = ?', [n, id]);
    await tx.execute('UPDATE petty_wallets SET name = ? WHERE book_id = ?', [`${n} Wallet`, id]);
  });
}

/** Removes the book, its entries, its Perse and the Perse entries. */
export async function deleteBook(id: string): Promise<void> {
  await transaction(async tx => {
    const b = (
      await tx.execute(
        `SELECT name, (SELECT COUNT(*) FROM entries WHERE ledger_kind = 'book' AND ledger_id = books.id) AS n
         FROM books WHERE id = ?`,
        [id],
      )
    ).rows?.[0];
    if (b) {
      await writeLog(tx, {
        action: 'deleted',
        what: 'book',
        placeKind: 'book',
        placeId: id,
        placeName: b.name,
        detail: `With its ${Number(b.n)} entr${Number(b.n) === 1 ? 'y' : 'ies'} and its wallet`,
        refId: id,
      });
    }
    await tx.execute(
      "DELETE FROM entries WHERE ledger_kind = 'petty' AND ledger_id IN (SELECT id FROM petty_wallets WHERE book_id = ?)",
      [id],
    );
    await tx.execute("DELETE FROM entries WHERE ledger_kind = 'book' AND ledger_id = ?", [id]);
    await tx.execute('DELETE FROM petty_wallets WHERE book_id = ?', [id]);
    await tx.execute('DELETE FROM books WHERE id = ?', [id]);
  });
}

// ---------- Perse wallets ----------

export async function getPettyWallet(id: string): Promise<PettyWallet | null> {
  const r = await one(
    'SELECT p.*, b.name AS book_name FROM petty_wallets p LEFT JOIN books b ON b.id = p.book_id WHERE p.id = ?',
    [id],
  );
  if (!r.id) return null;
  return { id: r.id, name: r.name, bookId: r.book_id ?? null, bookName: r.book_name ?? null };
}

export interface PrivatePetty extends PettyWallet {
  totalIn: number;
  /** Spends only. */
  totalOut: number;
  /** Cash removed (not spent). */
  removed: number;
  balance: number;
  count: number;
  /** When money was last added to it (any entry); its creation if none. */
  lastAt: string;
}

/** Independent Perse wallets: not attached to any book. */
export async function listPrivatePetties(): Promise<PrivatePetty[]> {
  const rows = await query(
    `SELECT p.id, p.name,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id AND type = 'in' AND ${NOT_RETURN}) AS t_in,
       (SELECT COALESCE(SUM(CASE type WHEN 'out' THEN amount ELSE -amount END), 0) FROM entries
         WHERE ledger_kind = 'petty' AND ledger_id = p.id
           AND ((type = 'out' AND source IS NULL) OR (type = 'in' AND source = 'return'))) AS t_out,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id AND type = 'out' AND source IS NOT NULL) AS t_removed,
       (SELECT COUNT(*) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id) AS cnt,
       COALESCE((SELECT MAX(created_at) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = p.id), p.created_at) AS last_at
     FROM petty_wallets p WHERE p.book_id IS NULL ORDER BY p.created_at`,
  );
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    bookId: null,
    bookName: null,
    totalIn: Number(r.t_in),
    totalOut: Number(r.t_out),
    removed: Number(r.t_removed),
    balance: Number(r.t_in) - Number(r.t_out) - Number(r.t_removed),
    count: Number(r.cnt),
    lastAt: r.last_at,
  }));
}

/** Most recently used first. */
export function byRecent<T extends { lastAt: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
}

export async function createPrivatePetty(name: string): Promise<string> {
  const n = name.trim();
  if (!n) throw new Error('Give the wallet a name');
  const id = uuid();
  const now = nowISO();
  await transaction(async tx => {
    await tx.execute('INSERT INTO petty_wallets (id, book_id, name, created_at) VALUES (?, NULL, ?, ?)', [id, n, now]);
    await writeLog(tx, { action: 'added', what: 'perse', placeKind: 'petty', placeId: id, placeName: n, refId: id, refAt: now });
  });
  return id;
}

export async function renamePrivatePetty(id: string, name: string): Promise<void> {
  const n = name.trim();
  if (!n) throw new Error('Give the wallet a name');
  await transaction(async tx => {
    const old = (await tx.execute('SELECT name FROM petty_wallets WHERE id = ? AND book_id IS NULL', [id])).rows?.[0]?.name;
    if (old != null && old !== n) {
      await writeLog(tx, {
        action: 'edited',
        what: 'perse',
        placeKind: 'petty',
        placeId: id,
        placeName: n,
        detail: `Name: ${old} → ${n}`,
        refId: id,
      });
    }
    await tx.execute('UPDATE petty_wallets SET name = ? WHERE id = ? AND book_id IS NULL', [n, id]);
  });
}

/**
 * Deletes an independent Perse and its entries.
 * Money it took from the main account is removed from the bank history too, so the bank goes back up.
 */
export async function deletePrivatePetty(id: string): Promise<void> {
  await transaction(async tx => {
    const p = (
      await tx.execute(
        `SELECT name, (SELECT COUNT(*) FROM entries WHERE ledger_kind = 'petty' AND ledger_id = petty_wallets.id) AS n
         FROM petty_wallets WHERE id = ? AND book_id IS NULL`,
        [id],
      )
    ).rows?.[0];
    if (p) {
      await writeLog(tx, {
        action: 'deleted',
        what: 'perse',
        placeKind: 'petty',
        placeId: id,
        placeName: p.name,
        detail: `With its ${Number(p.n)} entr${Number(p.n) === 1 ? 'y' : 'ies'}`,
        refId: id,
      });
    }
    await tx.execute(
      "DELETE FROM bank_txns WHERE id IN (SELECT link_id FROM entries WHERE ledger_kind = 'petty' AND ledger_id = ? AND link_id IS NOT NULL)",
      [id],
    );
    await tx.execute("DELETE FROM entries WHERE ledger_kind = 'petty' AND ledger_id = ?", [id]);
    await tx.execute('DELETE FROM petty_wallets WHERE id = ? AND book_id IS NULL', [id]);
  });
}

// ---------- Ledgers (a book, or a Perse) ----------

export interface LedgerInfo extends LedgerRef {
  name: string;
  /** For a book's Perse */
  bookId: string | null;
  bookName: string | null;
}

export async function getLedgerInfo(ref: LedgerRef): Promise<LedgerInfo | null> {
  if (ref.kind === 'book') {
    const r = await one('SELECT * FROM books WHERE id = ?', [ref.id]);
    return r.id ? { ...ref, name: r.name, bookId: r.id, bookName: r.name } : null;
  }
  const w = await getPettyWallet(ref.id);
  return w ? { ...ref, name: w.name, bookId: w.bookId, bookName: w.bookName } : null;
}

/** Everything a quick entry can go to: each independent Perse, each book, each book's Perse. */
export async function listLedgers(): Promise<LedgerInfo[]> {
  const out: LedgerInfo[] = (await listPrivatePetties()).map(p => ({
    kind: 'petty' as const,
    id: p.id,
    name: p.name,
    bookId: null,
    bookName: null,
  }));
  const rows = await query(
    `SELECT b.id, b.name, p.id AS petty_id FROM books b LEFT JOIN petty_wallets p ON p.book_id = b.id
     WHERE b.archived = 0 ORDER BY b.created_at`,
  );
  for (const r of rows) {
    out.push({ kind: 'book', id: r.id, name: r.name, bookId: r.id, bookName: r.name });
    if (r.petty_id) out.push({ kind: 'petty', id: r.petty_id, name: `${r.name} Wallet`, bookId: r.id, bookName: r.name });
  }
  return out;
}

export async function getLedgerSummary(ref: LedgerRef): Promise<LedgerSummary> {
  const todayStart = startOfDay().toISOString();
  const r = await one(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'in' AND ${NOT_RETURN} THEN amount END), 0) AS t_in,
       COALESCE(SUM(CASE WHEN type = 'out' AND source IS NULL THEN amount WHEN type = 'in' AND source = 'return' THEN -amount END), 0) AS t_out,
       COALESCE(SUM(CASE WHEN type = 'out' AND source IS NOT NULL THEN amount END), 0) AS t_removed,
       COALESCE(SUM(CASE WHEN type = 'out' AND source IS NULL AND at >= ? THEN amount END), 0) AS today,
       COUNT(*) AS cnt
     FROM entries WHERE ledger_kind = ? AND ledger_id = ?`,
    [todayStart, ref.kind, ref.id],
  );
  const totalIn = Number(r.t_in ?? 0);
  const totalOut = Number(r.t_out ?? 0);
  const removed = Number(r.t_removed ?? 0);
  return {
    totalIn,
    totalOut,
    removed,
    balance: totalIn - totalOut - removed,
    count: Number(r.cnt ?? 0),
    outToday: Number(r.today ?? 0),
  };
}

/** Which ledger the widget / quick add uses. Falls back to the first one available, null if there is none. */
export async function getQuickLedger(): Promise<LedgerInfo | null> {
  const raw = await getMeta('quick_ledger');
  if (raw) {
    const [kind, id] = raw.split(':');
    if ((kind === 'book' || kind === 'petty') && id) {
      const info = await getLedgerInfo({ kind, id });
      if (info) return info;
    }
  }
  return (await listLedgers())[0] ?? null;
}

export async function setQuickLedger(ref: LedgerRef): Promise<void> {
  await setMeta('quick_ledger', `${ref.kind}:${ref.id}`);
}

// ---------- Categories ----------

export async function listCategories(): Promise<Category[]> {
  const rows = await query('SELECT * FROM categories ORDER BY kind DESC, sort_order, name');
  return rows.map(toCategory);
}

export async function addCategory(input: {
  name: string;
  icon?: string;
  color?: string;
  kind: CategoryKind;
}): Promise<Category> {
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required');
  const existing = await query('SELECT * FROM categories WHERE lower(name) = lower(?) AND kind = ?', [name, input.kind]);
  if (existing[0]) {
    await run('UPDATE categories SET hidden = 0 WHERE id = ?', [existing[0].id]);
    return { ...toCategory(existing[0]), hidden: false };
  }
  const maxRows = await query('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories');
  const cat: Category = {
    id: uuid(),
    name,
    icon: input.icon || 'tag',
    color: input.color || '#7A8794',
    kind: input.kind,
    isDefault: false,
    isSystem: false,
    hidden: false,
    sortOrder: Number(maxRows[0]?.m ?? 0) + 1,
  };
  await run(
    `INSERT INTO categories (id, name, icon, color, kind, is_default, is_system, hidden, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`,
    [cat.id, cat.name, cat.icon, cat.color, cat.kind, cat.sortOrder, nowISO()],
  );
  return cat;
}

export async function updateCategory(
  id: string,
  patch: Partial<Pick<Category, 'name' | 'icon' | 'color' | 'hidden'>>,
): Promise<void> {
  const sets: string[] = [];
  const params: any[] = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    params.push(patch.name.trim());
  }
  if (patch.icon !== undefined) {
    sets.push('icon = ?');
    params.push(patch.icon || 'tag');
  }
  if (patch.color !== undefined) {
    sets.push('color = ?');
    params.push(patch.color);
  }
  if (patch.hidden !== undefined) {
    sets.push('hidden = ?');
    params.push(patch.hidden ? 1 : 0);
  }
  if (!sets.length) return;
  params.push(id);
  await run(`UPDATE categories SET ${sets.join(', ')} WHERE id = ?`, params);
}

/** Entries in this category become uncategorized; its sub-categories are deleted. */
export async function deleteCategory(id: string): Promise<void> {
  await transaction(async tx => {
    await tx.execute(
      'UPDATE entries SET category_id = NULL, subcategory_id = NULL, updated_at = ? WHERE category_id = ?',
      [nowISO(), id],
    );
    await tx.execute('DELETE FROM subcategories WHERE category_id = ?', [id]);
    await tx.execute('DELETE FROM categories WHERE id = ? AND is_system = 0', [id]);
  });
}

// ---------- Sub-categories ----------

export async function listSubcategories(): Promise<Subcategory[]> {
  const rows = await query('SELECT * FROM subcategories ORDER BY sort_order, name COLLATE NOCASE');
  return rows.map(toSubcategory);
}

export async function addSubcategory(categoryId: string, name: string): Promise<Subcategory> {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) throw new Error('Sub-category name is required');
  const existing = await query('SELECT * FROM subcategories WHERE category_id = ? AND lower(name) = lower(?)', [
    categoryId,
    n,
  ]);
  if (existing[0]) return toSubcategory(existing[0]);
  const max = await query('SELECT COALESCE(MAX(sort_order), 0) AS m FROM subcategories WHERE category_id = ?', [categoryId]);
  const sub: Subcategory = { id: uuid(), categoryId, name: n, sortOrder: Number(max[0]?.m ?? 0) + 1 };
  await run('INSERT INTO subcategories (id, category_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
    sub.id,
    categoryId,
    n,
    sub.sortOrder,
    nowISO(),
  ]);
  return sub;
}

export async function renameSubcategory(id: string, name: string): Promise<void> {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) throw new Error('Sub-category name is required');
  await run('UPDATE subcategories SET name = ? WHERE id = ?', [n, id]);
}

/** Its entries keep their category, without the sub-category. */
export async function deleteSubcategory(id: string): Promise<void> {
  await transaction(async tx => {
    await tx.execute('UPDATE entries SET subcategory_id = NULL, updated_at = ? WHERE subcategory_id = ?', [nowISO(), id]);
    await tx.execute('DELETE FROM subcategories WHERE id = ?', [id]);
  });
}

// ---------- Entries ----------

export const ENTRY_COLUMNS = `e.*, c.name AS c_name, c.icon AS c_icon, c.color AS c_color,
  sc.name AS sc_name, pe.name AS pe_name, f.name AS f_name`;
export const ENTRY_JOINS = `
  LEFT JOIN categories c ON c.id = e.category_id
  LEFT JOIN subcategories sc ON sc.id = e.subcategory_id
  LEFT JOIN kank_people pe ON pe.id = e.person_id
  LEFT JOIN firms f ON f.id = e.firm_id`;
const ENTRY_SELECT = `SELECT ${ENTRY_COLUMNS} FROM entries e ${ENTRY_JOINS}`;

export interface NewEntry extends LedgerRef {
  type: EntryType;
  amount: number;
  categoryId: string | null;
  subcategoryId?: string | null;
  personId?: string | null;
  firmId?: string | null;
  note?: string;
  at?: string;
  /**
   * Perse only. Cash added: true = taken from the main account.
   * On a Perse cash-out it makes it "Remove cash" (not a spend): true = back to the main account.
   */
  fromMain?: boolean;
}

// ---------- Perse: never below 0 ----------

async function perseBalance(tx: Executor, pettyId: string): Promise<number> {
  const r = await tx.execute(
    `SELECT COALESCE(SUM(CASE type WHEN 'in' THEN amount ELSE -amount END), 0) AS bal
     FROM entries WHERE ledger_kind = 'petty' AND ledger_id = ?`,
    [pettyId],
  );
  return Number(r.rows?.[0]?.bal ?? 0);
}

/**
 * A change that takes `-delta` out of a Perse must leave it at 0 or more.
 * (Changes that add money, or don't change the balance, are always fine, even for old data already below 0.)
 */
async function guardPerse(tx: Executor, pettyId: string, delta: number, what: 'spend' | 'added') {
  if (delta >= 0) return;
  const bal = await perseBalance(tx, pettyId);
  if (bal + delta >= 0) return;
  if (what === 'spend') throw new Error(bal > 0 ? `Only ${formatPlain(bal)} left in this wallet` : 'Nothing left in this wallet');
  throw new Error(`Can't: this wallet would go below 0 (only ${formatPlain(Math.max(0, bal))} left)`);
}

/**
 * Adds a cash in / cash out.
 * A Perse-in taken from the main account also writes the other side:
 *   - book's Perse  -> a "Perse" cash-out in that book (so the bank goes down through the book)
 *   - private Perse -> a withdrawal straight from the bank
 */
export async function addEntry(input: NewEntry): Promise<string> {
  // A book cash out with category "Wallet" = money moved into that book's own wallet: written as the
  // wallet's "Add cash, taken from the main account", which writes the linked "Wallet" line in the book.
  if (input.kind === 'book' && input.type === 'out' && input.categoryId === PETTY_CATEGORY_ID) {
    const book = await getBook(input.id);
    if (!book) throw new Error('Book not found');
    return addEntry({ kind: 'petty', id: book.pettyId, type: 'in', amount: input.amount, categoryId: null, note: input.note, at: input.at, fromMain: true });
  }
  const now = nowISO();
  const at = input.at ?? now;
  const id = uuid();
  const note = input.note?.trim() || null;
  const isPetty = input.kind === 'petty';
  const isRemoval = isPetty && input.type === 'out' && input.fromMain !== undefined;
  const isFunding = isPetty && !!input.fromMain; // money moves between the Perse and the main account / book
  const back = input.type === 'out'; // Remove cash back to the main account: the other side is a cash in
  const wallet = isFunding ? await getPettyWallet(input.id) : null;
  if (isFunding && !wallet) throw new Error('Wallet not found');

  await transaction(async tx => {
    if (input.kind === 'petty' && input.type === 'out') await guardPerse(tx, input.id, -input.amount, 'spend');
    let linkId: string | null = null;
    if (isFunding && wallet) {
      linkId = uuid();
      if (wallet.bookId) {
        await tx.execute(
          `INSERT INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, note, at, source, link_id, created_at, updated_at)
           VALUES (?, 'book', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [linkId, wallet.bookId, back ? 'in' : 'out', input.amount, PETTY_CATEGORY_ID, note, at, id, now, now],
        );
      } else {
        await tx.execute(
          `INSERT INTO bank_txns (id, account_id, type, kind, amount, note, at, link_id, created_at)
           VALUES (?, ?, ?, 'petty', ?, ?, ?, ?, ?)`,
          [linkId, MAIN_BANK_ID, back ? 'in' : 'out', input.amount, note ?? `${back ? 'From' : 'To'} ${wallet.name}`, at, id, now],
        );
      }
    }
    const source = (isPetty && input.type === 'in') || isRemoval ? (isFunding ? 'bank' : 'other') : null;
    await tx.execute(
      `INSERT INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, subcategory_id, person_id, firm_id,
                            note, at, source, link_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.kind,
        input.id,
        input.type,
        input.amount,
        input.categoryId,
        input.categoryId ? input.subcategoryId ?? null : null,
        input.personId ?? null,
        input.firmId ?? null,
        note,
        at,
        source,
        linkId,
        now,
        now,
      ],
    );
    const snap = await entrySnap(tx, id);
    if (snap) await logEntry(tx, snap, 'added');
  });
  return id;
}

export async function getEntry(id: string): Promise<Entry | null> {
  const rows = await query(`${ENTRY_SELECT} WHERE e.id = ?`, [id]);
  return rows[0] ? toEntry(rows[0]) : null;
}

/** Amount and note changes are mirrored to the linked row (book "Perse" line or bank withdrawal). */
export async function updateEntry(
  id: string,
  patch: {
    amount?: number;
    categoryId?: string | null;
    subcategoryId?: string | null;
    personId?: string | null;
    firmId?: string | null;
    note?: string | null;
  },
): Promise<void> {
  const e = await getEntry(id);
  if (!e) return;
  const now = nowISO();
  await transaction(async tx => {
    const before = await entrySnap(tx, id);
    // Returns: a spend can't be made smaller than what was returned; a return can't be more than its spend.
    if (patch.amount !== undefined && e.ledgerKind === 'petty') {
      if (e.type === 'out' && !e.source) {
        const back = await returnedTotal(tx, e.id);
        if (patch.amount < back) throw new Error(`${formatPlain(back)} of this was already returned`);
      } else if (e.returnOf) {
        await checkReturn(tx, e.returnOf, patch.amount, e.id);
      }
    }
    // Perse can't go below 0: a bigger spend, or less money added (also through a book's "Perse" line).
    if (patch.amount !== undefined) {
      const diff = patch.amount - e.amount;
      if (e.ledgerKind === 'petty') await guardPerse(tx, e.ledgerId, e.type === 'out' ? -diff : diff, e.type === 'out' ? 'spend' : 'added');
      else if (e.linkId) {
        const r = await tx.execute("SELECT ledger_id, type FROM entries WHERE id = ? AND ledger_kind = 'petty'", [e.linkId]);
        const p = r.rows?.[0];
        if (p) await guardPerse(tx, p.ledger_id, p.type === 'in' ? diff : -diff, p.type === 'in' ? 'added' : 'spend');
      }
    }
    const sets: string[] = ['updated_at = ?'];
    const params: any[] = [now];
    if (patch.amount !== undefined) {
      sets.push('amount = ?');
      params.push(patch.amount);
    }
    if (patch.categoryId !== undefined && !(e.ledgerKind === 'book' && e.linkId)) {
      sets.push('category_id = ?', 'subcategory_id = ?');
      params.push(patch.categoryId, patch.categoryId ? patch.subcategoryId ?? null : null);
    }
    if (patch.personId !== undefined) {
      sets.push('person_id = ?');
      params.push(patch.personId);
    }
    if (patch.firmId !== undefined) {
      sets.push('firm_id = ?');
      params.push(patch.firmId);
    }
    if (patch.note !== undefined) {
      sets.push('note = ?');
      params.push(patch.note?.trim() || null);
    }
    params.push(id);
    await tx.execute(`UPDATE entries SET ${sets.join(', ')} WHERE id = ?`, params);

    // A return keeps the category of its spend (so the category totals come down by what was returned).
    if (patch.categoryId !== undefined && e.ledgerKind === 'petty' && e.type === 'out') {
      await tx.execute('UPDATE entries SET category_id = ?, subcategory_id = ? WHERE return_of = ?', [
        patch.categoryId,
        patch.categoryId ? patch.subcategoryId ?? null : null,
        id,
      ]);
    }

    if (e.linkId && patch.amount !== undefined) {
      await tx.execute('UPDATE entries SET amount = ?, updated_at = ? WHERE id = ?', [patch.amount, now, e.linkId]);
      await tx.execute('UPDATE bank_txns SET amount = ? WHERE id = ?', [patch.amount, e.linkId]);
    }
    const after = await entrySnap(tx, id);
    if (before && after) await logEntryEdit(tx, before, after);
  });
}

/** Deleting either side of a Perse funding deletes both. Money added to a Perse can't be deleted if the Perse would go below 0. */
export async function deleteEntry(id: string): Promise<void> {
  const e = await getEntry(id);
  await transaction(async tx => {
    // Log it before it is gone: a book's "Perse" line is logged as the Perse side (where it was added).
    const linked = e?.ledgerKind === 'book' && e.linkId ? await entrySnap(tx, e.linkId) : null;
    const snap = linked ?? (await entrySnap(tx, id));
    if (snap) {
      const returned = e?.ledgerKind === 'petty' && e.type === 'out' ? await returnedTotal(tx, id) : 0;
      await logEntry(tx, snap, 'deleted', {
        detail: [
          linked && e?.ledgerKind === 'book' ? 'Deleted from the book' : null,
          returned > 0 ? `Its returns (${formatPlain(returned)}) were deleted too` : null,
        ]
          .filter(Boolean)
          .join('\n') || null,
      });
    }
    if (e?.ledgerKind === 'petty' && e.type === 'in') await guardPerse(tx, e.ledgerId, -e.amount, 'added');
    if (e?.ledgerKind === 'petty' && e.type === 'out') await tx.execute('DELETE FROM entries WHERE return_of = ?', [id]);
    else if (e?.ledgerKind === 'book' && e.linkId) {
      const r = await tx.execute(
        "SELECT ledger_id, amount FROM entries WHERE id = ? AND ledger_kind = 'petty' AND type = 'in'",
        [e.linkId],
      );
      if (r.rows?.[0]) await guardPerse(tx, r.rows[0].ledger_id, -Number(r.rows[0].amount), 'added');
    }
    if (e?.linkId) {
      await tx.execute('DELETE FROM entries WHERE id = ?', [e.linkId]);
      await tx.execute('DELETE FROM bank_txns WHERE id = ?', [e.linkId]);
    }
    await tx.execute('DELETE FROM entries WHERE id = ?', [id]);
  });
}

// ---------- Returns (Perse) ----------
//
// "Returned": something bought from a Perse was given back. The spend stays; a Perse cash in with
// source 'return' and return_of = the spend puts the money back. It has the spend's category, and
// Perse totals count it as less spent (not as cash added).

async function returnedTotal(tx: Executor, spendId: string, excludeId?: string): Promise<number> {
  const r = await tx.execute('SELECT COALESCE(SUM(amount), 0) AS t FROM entries WHERE return_of = ? AND id != ?', [
    spendId,
    excludeId ?? '',
  ]);
  return Number(r.rows?.[0]?.t ?? 0);
}

/** Throws when returning `amount` would give back more than the spend. */
async function checkReturn(tx: Executor, spendId: string, amount: number, excludeId?: string) {
  const r = await tx.execute(
    "SELECT amount FROM entries WHERE id = ? AND ledger_kind = 'petty' AND type = 'out' AND source IS NULL",
    [spendId],
  );
  if (!r.rows?.[0]) throw new Error('Only a wallet spend can be returned');
  const open = Number(r.rows[0].amount) - (await returnedTotal(tx, spendId, excludeId));
  if (amount > open) {
    throw new Error(open > 0 ? `Only ${formatPlain(open)} of this spend can still be returned` : 'This spend was already fully returned');
  }
}

/** Records money back for a returned Perse spend. */
export async function addReturn(input: { spendId: string; amount: number; at?: string; note?: string }): Promise<string> {
  const spend = await getEntry(input.spendId);
  if (!spend || spend.ledgerKind !== 'petty' || spend.type !== 'out' || spend.source) {
    throw new Error('Only a wallet spend can be returned');
  }
  if (!(input.amount > 0)) throw new Error('Enter an amount');
  const id = uuid();
  const now = nowISO();
  await transaction(async tx => {
    await checkReturn(tx, spend.id, input.amount);
    await tx.execute(
      `INSERT INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, subcategory_id, person_id, firm_id,
                            note, at, source, link_id, return_of, created_at, updated_at)
       VALUES (?, 'petty', ?, 'in', ?, ?, ?, ?, ?, ?, ?, 'return', NULL, ?, ?, ?)`,
      [
        id,
        spend.ledgerId,
        input.amount,
        spend.categoryId,
        spend.subcategoryId,
        spend.personId,
        spend.firmId,
        input.note?.trim() || null,
        input.at ?? now,
        spend.id,
        now,
        now,
      ],
    );
    const snap = await entrySnap(tx, id);
    if (snap) await logEntry(tx, snap, 'added', { detail: `For the spend of ${formatPlain(spend.amount)} on ${formatDate(spend.at)}` });
  });
  return id;
}

/** Returns of one spend, oldest first. */
export async function listReturns(spendId: string): Promise<Entry[]> {
  const rows = await query(`${ENTRY_SELECT} WHERE e.return_of = ? ORDER BY e.at`, [spendId]);
  return rows.map(toEntry);
}

/** How much was returned for each spend of a Perse (spend id -> total). */
export async function returnedBySpend(pettyId: string): Promise<Record<string, number>> {
  const rows = await query(
    `SELECT return_of AS sid, SUM(amount) AS t FROM entries
     WHERE ledger_kind = 'petty' AND ledger_id = ? AND source = 'return' GROUP BY return_of`,
    [pettyId],
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.sid] = Number(r.t);
  return out;
}

export interface EntryFilter {
  type?: EntryType;
  /** undefined = any, null = uncategorized, string = that category */
  categoryId?: string | null;
  from?: string;
  /** Only entries before this time. */
  to?: string;
  limit?: number;
}

export async function listEntries(ref: LedgerRef, f: EntryFilter = {}): Promise<Entry[]> {
  const where: string[] = ['e.ledger_kind = ?', 'e.ledger_id = ?'];
  const params: any[] = [ref.kind, ref.id];
  if (f.type) {
    where.push('e.type = ?');
    params.push(f.type);
    // In a Perse, "cash out" means spends and "cash in" means cash added (not cash removed / money back)
    if (ref.kind === 'petty') where.push(f.type === 'out' ? 'e.source IS NULL' : "COALESCE(e.source, '') != 'return'");
  }
  if (f.from) {
    where.push('e.at >= ?');
    params.push(f.from);
  }
  if (f.to) {
    where.push('e.at < ?');
    params.push(f.to);
  }
  if (f.categoryId === null) {
    where.push('e.category_id IS NULL');
  } else if (typeof f.categoryId === 'string') {
    where.push('e.category_id = ?');
    params.push(f.categoryId);
  }
  const limit = f.limit ? ` LIMIT ${Math.floor(f.limit)}` : '';
  const rows = await query(`${ENTRY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.at DESC${limit}`, params);
  return rows.map(toEntry);
}

export async function categoryBreakdown(
  ref: LedgerRef,
  type: EntryType,
  from?: string,
  to?: string,
): Promise<BreakdownRow[]> {
  const where: string[] = ['e.ledger_kind = ?', 'e.ledger_id = ?'];
  const params: any[] = [ref.kind, ref.id];
  if (ref.kind === 'petty' && type === 'out') {
    // Perse spending: spends (not cash removed), less what was returned
    where.push("((e.type = 'out' AND e.source IS NULL) OR (e.type = 'in' AND e.source = 'return'))");
  } else if (ref.kind === 'petty') {
    where.push("e.type = 'in'", "COALESCE(e.source, '') != 'return'");
  } else {
    where.push('e.type = ?');
    params.push(type);
  }
  if (from) {
    where.push('e.at >= ?');
    params.push(from);
  }
  if (to) {
    where.push('e.at < ?');
    params.push(to);
  }
  const rows = await query(
    `SELECT e.category_id AS cid, c.name AS name, c.icon AS icon, c.color AS color,
            SUM(CASE WHEN e.type = ? THEN e.amount ELSE -e.amount END) AS total,
            SUM(CASE WHEN e.type = ? THEN 1 ELSE 0 END) AS cnt
     FROM entries e LEFT JOIN categories c ON c.id = e.category_id
     WHERE ${where.join(' AND ')}
     GROUP BY e.category_id
     HAVING total != 0
     ORDER BY total DESC`,
    [type, type, ...params],
  );
  return rows.map(r => ({
    categoryId: r.cid ?? null,
    name: r.cid ? r.name : 'Uncategorized',
    icon: r.cid ? r.icon : 'circle-help',
    color: r.cid ? r.color : '#B0B7C0',
    total: Number(r.total),
    count: Number(r.cnt),
  }));
}

// ---------- Full export / replace (backup & restore) ----------

export interface DataSnapshot {
  currency: string;
  meta?: Record<string, string | null>;
  bank_accounts: any[];
  bank_txns: any[];
  books: any[];
  petty_wallets: any[];
  categories: any[];
  entries: any[];
  /** Added in schema v3; missing in older backups. */
  kank_people?: any[];
  kank_txns?: any[];
  kank_allocs?: any[];
  /** Added in schema v4. */
  subcategories?: any[];
  firms?: any[];
  /** Added in schema v9; a backup without it gets logs made from its data. */
  logs?: any[];
  /** Added in schema v10. */
  reminders?: any[];
}

const COLUMNS = {
  bank_accounts: ['id', 'name', 'created_at'],
  categories: ['id', 'name', 'icon', 'color', 'kind', 'is_default', 'is_system', 'hidden', 'sort_order', 'created_at'],
  books: ['id', 'name', 'account_id', 'archived', 'created_at'],
  petty_wallets: ['id', 'book_id', 'name', 'created_at'],
  bank_txns: ['id', 'account_id', 'type', 'kind', 'amount', 'note', 'at', 'link_id', 'created_at'],
  kank_people: ['id', 'name', 'phone', 'note', 'created_at', 'in_kanks'],
  kank_txns: ['id', 'person_id', 'kind', 'dir', 'amount', 'note', 'at', 'due_at', 'created_at', 'updated_at', 'extra_of'],
  kank_allocs: ['id', 'payment_id', 'loan_id', 'amount'],
  subcategories: ['id', 'category_id', 'name', 'sort_order', 'created_at'],
  firms: ['id', 'name', 'phone', 'note', 'created_at'],
  entries: [
    'id',
    'ledger_kind',
    'ledger_id',
    'type',
    'amount',
    'category_id',
    'subcategory_id',
    'person_id',
    'firm_id',
    'note',
    'at',
    'source',
    'link_id',
    'created_at',
    'updated_at',
    'return_of',
  ],
  logs: [
    'id',
    'at',
    'action',
    'what',
    'place_kind',
    'place_id',
    'place_name',
    'type',
    'amount',
    'old_amount',
    'category',
    'note',
    'detail',
    'ref_id',
    'ref_at',
  ],
  reminders: [
    'id',
    'title',
    'kind',
    'amount',
    'note',
    'start_day',
    'due_day',
    'alarm_time',
    'days_before',
    'remind_mode',
    'repeat',
    'enabled',
    'done_at',
    'paid_count',
    'last_paid_at',
    'created_at',
    'updated_at',
    'pay_kind',
    'pay_target',
    'pay_category',
  ],
} as const;

type TableName = keyof typeof COLUMNS;
/** Insert order (parents first). Delete runs in reverse. */
const TABLES: TableName[] = [
  'bank_accounts',
  'categories',
  'subcategories',
  'books',
  'petty_wallets',
  'bank_txns',
  'firms',
  'kank_people',
  'entries',
  'kank_txns',
  'kank_allocs',
  'logs',
  'reminders',
];
const META_KEYS = ['bank_setup', 'quick_ledger'];

export async function exportAll(): Promise<DataSnapshot> {
  const pick = async (t: TableName) => {
    const rows = await query(`SELECT ${COLUMNS[t].join(', ')} FROM ${t}`);
    return rows.map(r => {
      const o: Record<string, any> = {};
      for (const c of COLUMNS[t]) o[c] = r[c] ?? null;
      return o;
    });
  };
  const meta: Record<string, string | null> = {};
  for (const k of META_KEYS) meta[k] = await getMeta(k);
  const snap: any = { currency: await getCurrency(), meta };
  for (const t of TABLES) snap[t] = await pick(t);
  return snap as DataSnapshot;
}

const V1_ICONS: Record<string, string> = {
  cat_food: 'utensils',
  cat_groceries: 'shopping-cart',
  cat_transport: 'car',
  cat_fuel: 'fuel',
  cat_shopping: 'shopping-bag',
  cat_bills: 'receipt',
  cat_health: 'heart-pulse',
  cat_other: 'package',
};

/** Old (format 1) backups only had one Perse wallet: it becomes the private Perse. */
export function convertV1Snapshot(d: any): DataSnapshot {
  return {
    currency: d.currency || 'AED',
    meta: {},
    bank_accounts: [],
    bank_txns: [],
    books: [],
    petty_wallets: [{ id: PRIVATE_PETTY_ID, book_id: null, name: 'Wallet', created_at: new Date().toISOString() }],
    categories: (d.categories ?? []).map((c: any) => ({
      ...c,
      icon: V1_ICONS[c.id] ?? 'tag',
      kind: 'out',
      is_system: 0,
    })),
    entries: [
      ...(d.topups ?? []).map((t: any) => ({
        id: t.id,
        ledger_kind: 'petty',
        ledger_id: PRIVATE_PETTY_ID,
        type: 'in',
        amount: t.amount,
        category_id: null,
        note: t.note,
        at: t.received_at,
        source: 'other',
        link_id: null,
        created_at: t.created_at,
        updated_at: t.created_at,
      })),
      ...(d.expenses ?? []).map((e: any) => ({
        id: e.id,
        ledger_kind: 'petty',
        ledger_id: PRIVATE_PETTY_ID,
        type: 'out',
        amount: e.amount,
        category_id: e.category_id,
        note: e.note,
        at: e.spent_at,
        source: null,
        link_id: null,
        created_at: e.created_at,
        updated_at: e.updated_at,
      })),
    ],
  };
}

async function insertRows(tx: Executor, t: TableName, rows: any[]) {
  const cols = COLUMNS[t];
  const sql = `INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  for (const r of rows ?? []) {
    await tx.execute(
      sql,
      cols.map(c => (r[c] === undefined ? null : r[c])),
    );
  }
}

/** Wipes this phone's data and replaces it with the snapshot (exact duplicate). */
export async function replaceAll(s: DataSnapshot): Promise<void> {
  await transaction(async tx => {
    for (const t of [...TABLES].reverse()) await tx.execute(`DELETE FROM ${t}`);
    for (const k of META_KEYS) await tx.execute('DELETE FROM meta WHERE key = ?', [k]);
    for (const t of TABLES) await insertRows(tx, t, (s as any)[t]);
    // Backups made before logs existed: start the logs from what is in the backup.
    if (!Array.isArray((s as any).logs)) await backfillLogs(tx);
    // Backups made before "Perse" was renamed "Wallet".
    await renamePerseToWallet(tx);
    await tx.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', ['currency', s.currency || 'AED']);
    for (const [k, v] of Object.entries(s.meta ?? {})) {
      if (v != null && META_KEYS.includes(k)) {
        await tx.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [k, v]);
      }
    }
    // Bank account, private Perse and system categories always exist.
    await seedDefaults(tx, { withPrivatePetty: false });
  });
}

export async function hasAnyData(): Promise<boolean> {
  const r = await one(
    'SELECT (SELECT COUNT(*) FROM entries) + (SELECT COUNT(*) FROM bank_txns) + (SELECT COUNT(*) FROM books) + (SELECT COUNT(*) FROM kank_people) AS n',
  );
  return Number(r.n ?? 0) > 0;
}

// ---------- Dashboard (across all books and Perse) ----------

/** Cash in / cash out of all books since `from` (Perse is excluded so funding is not counted twice). */
export interface BookPeriod {
  id: string;
  name: string;
  totalIn: number;
  totalOut: number;
  count: number;
}

/** All books together between two times ([from, to)). */
export async function booksTotals(from: string, to: string): Promise<{ totalIn: number; totalOut: number; count: number }> {
  const r = await one(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'in' THEN amount END), 0) AS t_in,
       COALESCE(SUM(CASE WHEN type = 'out' THEN amount END), 0) AS t_out,
       COUNT(*) AS cnt
     FROM entries WHERE ledger_kind = 'book' AND at >= ? AND at < ?`,
    [from, to],
  );
  return { totalIn: Number(r.t_in ?? 0), totalOut: Number(r.t_out ?? 0), count: Number(r.cnt ?? 0) };
}

/** Each book that has entries between two times, with its totals there (biggest activity first). */
export async function booksInPeriod(from: string, to: string): Promise<BookPeriod[]> {
  const rows = await query(
    `SELECT b.id, b.name,
       COALESCE(SUM(CASE WHEN e.type = 'in' THEN e.amount END), 0) AS t_in,
       COALESCE(SUM(CASE WHEN e.type = 'out' THEN e.amount END), 0) AS t_out,
       COUNT(*) AS cnt
     FROM entries e JOIN books b ON b.id = e.ledger_id
     WHERE e.ledger_kind = 'book' AND e.at >= ? AND e.at < ?
     GROUP BY b.id
     ORDER BY (t_in + t_out) DESC, b.name`,
    [from, to],
  );
  return rows.map(r => ({ id: r.id, name: r.name, totalIn: Number(r.t_in), totalOut: Number(r.t_out), count: Number(r.cnt) }));
}

export async function booksOverview(from?: string): Promise<{ totalIn: number; totalOut: number }> {
  const r = await one(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'in' THEN amount END), 0) AS t_in,
       COALESCE(SUM(CASE WHEN type = 'out' THEN amount END), 0) AS t_out
     FROM entries WHERE ledger_kind = 'book' ${from ? 'AND at >= ?' : ''}`,
    from ? [from] : [],
  );
  return { totalIn: Number(r.t_in ?? 0), totalOut: Number(r.t_out ?? 0) };
}

/**
 * Spending by category across every book and Perse since `from`.
 * The "Perse" funding line is left out: the real spending is in the Perse itself.
 */
export async function overallBreakdown(type: EntryType, from?: string): Promise<BreakdownRow[]> {
  const rows = await query(
    `SELECT e.category_id AS cid, c.name AS name, c.icon AS icon, c.color AS color,
            SUM(e.amount) AS total, COUNT(*) AS cnt
     FROM entries e LEFT JOIN categories c ON c.id = e.category_id
     WHERE e.type = ? AND (e.category_id IS NULL OR e.category_id != ?) ${from ? 'AND e.at >= ?' : ''}
     GROUP BY e.category_id
     ORDER BY total DESC`,
    from ? [type, PETTY_CATEGORY_ID, from] : [type, PETTY_CATEGORY_ID],
  );
  return rows.map(r => ({
    categoryId: r.cid ?? null,
    name: r.cid ? r.name : 'Uncategorized',
    icon: r.cid ? r.icon : 'circle-help',
    color: r.cid ? r.color : '#B0B7C0',
    total: Number(r.total),
    count: Number(r.cnt),
  }));
}

export interface RecentEntry extends Entry {
  ledgerName: string;
}

export async function listRecentEntries(limit = 6): Promise<RecentEntry[]> {
  const rows = await query(
    `SELECT ${ENTRY_COLUMNS}, COALESCE(b.name, p.name) AS ledger_name
     FROM entries e ${ENTRY_JOINS}
     LEFT JOIN books b ON e.ledger_kind = 'book' AND b.id = e.ledger_id
     LEFT JOIN petty_wallets p ON e.ledger_kind = 'petty' AND p.id = e.ledger_id
     ORDER BY e.at DESC LIMIT ${Math.floor(limit)}`,
  );
  return rows.map(r => ({ ...toEntry(r), ledgerName: r.ledger_name ?? '' }));
}

/** Every entry with this person or firm, newest first, with the book / Perse name. */
export async function listEntriesFor(field: 'person_id' | 'firm_id', id: string): Promise<RecentEntry[]> {
  const rows = await query(
    `SELECT ${ENTRY_COLUMNS}, COALESCE(b.name, p.name) AS ledger_name
     FROM entries e ${ENTRY_JOINS}
     LEFT JOIN books b ON e.ledger_kind = 'book' AND b.id = e.ledger_id
     LEFT JOIN petty_wallets p ON e.ledger_kind = 'petty' AND p.id = e.ledger_id
     WHERE e.${field === 'person_id' ? 'person_id' : 'firm_id'} = ?
     ORDER BY e.at DESC`,
    [id],
  );
  return rows.map(r => ({ ...toEntry(r), ledgerName: r.ledger_name ?? '' }));
}
