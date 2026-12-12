import { open } from '@op-engineering/op-sqlite';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';

/** Minimal interface shared by the db and a transaction object. */
export interface Executor {
  execute(sql: string, params?: any[]): Promise<{ rows: any[] }>;
}

type Db = ReturnType<typeof open>;

export const SCHEMA_VERSION = 17;
export const DB_NAME = 'zaimspend.sqlite';

/** The single bank account (for now). Books post their cash in / cash out to it. */
export const MAIN_BANK_ID = 'bank_main';
/** The first independent Perse, created on install (others can be added). */
export const PRIVATE_PETTY_ID = 'petty_private';
/** System category used for the "Perse" cash-out line a book gets when its Perse is funded. */
export const PETTY_CATEGORY_ID = 'cat_petty';

let db: Db | null = null;
let initPromise: Promise<void> | null = null;

export function getDb(): Db {
  if (!db) {
    db = open({ name: DB_NAME });
  }
  return db;
}

/** Safe to call many times (app, quick-add popup and widget all call it). */
export function initDb(): Promise<void> {
  if (!initPromise) {
    initPromise = migrate().catch(e => {
      initPromise = null;
      throw e;
    });
  }
  return initPromise;
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const res = await getDb().execute(sql, params);
  return (res.rows ?? []) as T[];
}

export async function run(sql: string, params: any[] = []): Promise<void> {
  await getDb().execute(sql, params);
}

export async function transaction(fn: (tx: Executor) => Promise<void>): Promise<void> {
  await getDb().transaction(async tx => {
    await fn(tx as unknown as Executor);
  });
}

/**
 * entries is one table for every ledger:
 *   ledger_kind = 'book'  -> ledger_id = books.id        (posts to the bank account of the book)
 *   ledger_kind = 'petty' -> ledger_id = petty_wallets.id (does NOT touch the bank by itself)
 * link_id ties a Perse-in that was taken from the main account to the row that took it
 * (a book entry for a book's Perse, or a bank_txns row for the private Perse), and back.
 */
const SCHEMA_V2_TABLES = [
  `CREATE TABLE IF NOT EXISTS meta (
     key TEXT PRIMARY KEY NOT NULL,
     value TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS bank_accounts (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS bank_txns (
     id TEXT PRIMARY KEY NOT NULL,
     account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
     type TEXT NOT NULL,
     kind TEXT NOT NULL,
     amount INTEGER NOT NULL,
     note TEXT,
     at TEXT NOT NULL,
     link_id TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS books (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     account_id TEXT NOT NULL DEFAULT 'bank_main',
     archived INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS petty_wallets (
     id TEXT PRIMARY KEY NOT NULL,
     book_id TEXT REFERENCES books(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS entries (
     id TEXT PRIMARY KEY NOT NULL,
     ledger_kind TEXT NOT NULL,
     ledger_id TEXT NOT NULL,
     type TEXT NOT NULL,
     amount INTEGER NOT NULL,
     category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
     note TEXT,
     at TEXT NOT NULL,
     source TEXT,
     link_id TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_entries_ledger ON entries(ledger_kind, ledger_id, at)',
  'CREATE INDEX IF NOT EXISTS idx_entries_category ON entries(category_id)',
  'CREATE INDEX IF NOT EXISTS idx_bank_txns_account ON bank_txns(account_id, at)',
];

/** v3: Kanks (money lent to and borrowed from people). See db/kanks.ts. */
const SCHEMA_V3_KANKS = [
  `CREATE TABLE IF NOT EXISTS kank_people (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     phone TEXT,
     note TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS kank_txns (
     id TEXT PRIMARY KEY NOT NULL,
     person_id TEXT NOT NULL REFERENCES kank_people(id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     dir TEXT NOT NULL,
     amount INTEGER NOT NULL,
     note TEXT,
     at TEXT NOT NULL,
     due_at TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS kank_allocs (
     id TEXT PRIMARY KEY NOT NULL,
     payment_id TEXT NOT NULL REFERENCES kank_txns(id) ON DELETE CASCADE,
     loan_id TEXT NOT NULL REFERENCES kank_txns(id) ON DELETE CASCADE,
     amount INTEGER NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_kank_txns_person ON kank_txns(person_id, at)',
  'CREATE INDEX IF NOT EXISTS idx_kank_allocs_payment ON kank_allocs(payment_id)',
  'CREATE INDEX IF NOT EXISTS idx_kank_allocs_loan ON kank_allocs(loan_id)',
];

/**
 * v4: managers.
 *   subcategories        -> optional second level under a category (entries.subcategory_id)
 *   firms                -> shops / companies an entry was with (entries.firm_id)
 *   entries.person_id    -> a person from kank_people, which is the one people list shared by
 *                           the People manager and Kanks
 */
const SCHEMA_V4_MANAGERS = [
  `CREATE TABLE IF NOT EXISTS subcategories (
     id TEXT PRIMARY KEY NOT NULL,
     category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS firms (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     phone TEXT,
     note TEXT,
     created_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_subcategories_category ON subcategories(category_id)',
];

/**
 * v9: logs = what happened, newest first on the Logs page (added / edited / deleted, returns...).
 * A row is a copy taken at the time (names, amount), so it stays readable after the thing is deleted.
 *   action: 'added' | 'edited' | 'deleted'
 *   what:   'cash_in' | 'cash_out' (book), 'cash_added' | 'cash_removed' | 'spend' | 'returned' (Perse),
 *           'deposit' | 'withdraw' | 'opening' (bank), 'loan' | 'payment' (Kanks), 'book' | 'perse'
 *   place_kind / place_id / place_name: the book, Perse, bank or Kanks person
 *   type: 'in' | 'out' for the money (colour on the page), null for a book / Perse
 *   old_amount: the amount before an edit; detail: other changes ("Category Food → Fuel")
 *   ref_id / ref_at: the entry (or bank / Kanks row) and its own date
 */
const SCHEMA_V9_LOGS = [
  `CREATE TABLE IF NOT EXISTS logs (
     id TEXT PRIMARY KEY NOT NULL,
     at TEXT NOT NULL,
     action TEXT NOT NULL,
     what TEXT NOT NULL,
     place_kind TEXT,
     place_id TEXT,
     place_name TEXT,
     type TEXT,
     amount INTEGER,
     old_amount INTEGER,
     category TEXT,
     note TEXT,
     detail TEXT,
     ref_id TEXT,
     ref_at TEXT
   )`,
  'CREATE INDEX IF NOT EXISTS idx_logs_at ON logs(at)',
];

/**
 * v14: Go Dutch (split shared costs in a group). See db/dutch.ts and dutch/calc.ts.
 *   dutch_members.person_id -> kank_people (the shared People list); NULL for "Me" (is_me = 1) or a person since deleted
 *   (name keeps a copy). Balances are never stored: they are worked out from expenses, splits and payments.
 */
export /**
 * v17: Tasks (db/tasks.ts). task_groups = the lists on the Tasks page; tasks nest to any depth through parent_id
 * (NULL = top level). status 'open' | 'done' | 'cancelled'; struck / highlight are separate 0/1 marks.
 * parent_id has no foreign key on purpose (a restore inserts rows in any order); tasks.ts deletes subtasks itself.
 */
const SCHEMA_V17_TASKS = [
  `CREATE TABLE IF NOT EXISTS task_groups (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     color TEXT,
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tasks (
     id TEXT PRIMARY KEY NOT NULL,
     group_id TEXT NOT NULL REFERENCES task_groups(id) ON DELETE CASCADE,
     parent_id TEXT,
     title TEXT NOT NULL,
     note TEXT,
     status TEXT NOT NULL DEFAULT 'open',
     struck INTEGER NOT NULL DEFAULT 0,
     highlight INTEGER NOT NULL DEFAULT 0,
     sort_order INTEGER NOT NULL DEFAULT 0,
     done_at TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_tasks_group ON tasks(group_id)',
  'CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id)',
];

const SCHEMA_V14_DUTCH = [
  `CREATE TABLE IF NOT EXISTS dutch_groups (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS dutch_members (
     id TEXT PRIMARY KEY NOT NULL,
     group_id TEXT NOT NULL REFERENCES dutch_groups(id) ON DELETE CASCADE,
     person_id TEXT,
     name TEXT NOT NULL,
     is_me INTEGER NOT NULL DEFAULT 0,
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS dutch_expenses (
     id TEXT PRIMARY KEY NOT NULL,
     group_id TEXT NOT NULL REFERENCES dutch_groups(id) ON DELETE CASCADE,
     title TEXT NOT NULL,
     amount INTEGER NOT NULL,
     paid_by TEXT NOT NULL,
     mode TEXT NOT NULL,
     at TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS dutch_splits (
     id TEXT PRIMARY KEY NOT NULL,
     expense_id TEXT NOT NULL REFERENCES dutch_expenses(id) ON DELETE CASCADE,
     member_id TEXT NOT NULL,
     value INTEGER,
     amount INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS dutch_payments (
     id TEXT PRIMARY KEY NOT NULL,
     group_id TEXT NOT NULL REFERENCES dutch_groups(id) ON DELETE CASCADE,
     from_member TEXT NOT NULL,
     to_member TEXT NOT NULL,
     amount INTEGER NOT NULL,
     at TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_dutch_members_group ON dutch_members(group_id)',
  'CREATE INDEX IF NOT EXISTS idx_dutch_expenses_group ON dutch_expenses(group_id, at)',
  'CREATE INDEX IF NOT EXISTS idx_dutch_splits_expense ON dutch_splits(expense_id)',
  'CREATE INDEX IF NOT EXISTS idx_dutch_payments_group ON dutch_payments(group_id)',
];

/** v10: payment reminders (loan, bill, rent…) with an alarm time. See db/reminders.ts. */
const SCHEMA_V10_REMINDERS = [
  `CREATE TABLE IF NOT EXISTS reminders (
     id TEXT PRIMARY KEY NOT NULL,
     title TEXT NOT NULL,
     kind TEXT NOT NULL,
     amount INTEGER,
     note TEXT,
     start_day TEXT NOT NULL,
     due_day TEXT NOT NULL,
     alarm_time TEXT NOT NULL,
     days_before INTEGER NOT NULL DEFAULT 0,
     remind_mode TEXT NOT NULL DEFAULT 'before',
     repeat TEXT NOT NULL DEFAULT 'none',
     enabled INTEGER NOT NULL DEFAULT 1,
     done_at TEXT,
     paid_count INTEGER NOT NULL DEFAULT 0,
     last_paid_at TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
];

/**
 * v11: the user-facing name "Perse" became "Wallet". Renames the saved names that still say Perse: the system
 * category, the default wallet, each book's "<book> Perse" wallet, and the copies kept in the logs.
 * Also run after a restore, so an older backup comes in with the new names. A wallet the user named
 * something else is left alone.
 */
export async function renamePerseToWallet(tx: Executor) {
  await tx.execute("UPDATE categories SET name = 'Wallet' WHERE id = ? AND name = 'Perse'", [PETTY_CATEGORY_ID]);
  await tx.execute("UPDATE petty_wallets SET name = 'Wallet' WHERE name = 'Perse'");
  await tx.execute(
    "UPDATE petty_wallets SET name = substr(name, 1, length(name) - 6) || ' Wallet' WHERE book_id IS NOT NULL AND name LIKE '% Perse'",
  );
  await tx.execute("UPDATE logs SET place_name = 'Wallet' WHERE place_name = 'Perse'");
  await tx.execute(
    "UPDATE logs SET place_name = substr(place_name, 1, length(place_name) - 6) || ' Wallet' WHERE place_kind = 'petty' AND place_name LIKE '% Perse'",
  );
  await tx.execute("UPDATE logs SET category = 'Wallet' WHERE category = 'Perse'");
  await tx.execute("UPDATE logs SET category = 'Wallet' || substr(category, 6) WHERE category LIKE 'Perse ›%'");
}

/**
 * v13: the bank is only the total of the books, independent wallets are no longer tied to it.
 * Cash an independent wallet took from / gave back to the bank stays in the wallet as "somewhere else"
 * (source 'other'); the matching bank rows are deleted. Also run after a restore.
 */
export async function unlinkWalletsFromBank(tx: Executor) {
  const own = `SELECT e.id FROM entries e JOIN petty_wallets p ON p.id = e.ledger_id
               WHERE e.ledger_kind = 'petty' AND p.book_id IS NULL AND e.link_id IS NOT NULL`;
  await tx.execute(`DELETE FROM bank_txns WHERE link_id IN (${own})`);
  await tx.execute(`UPDATE entries SET link_id = NULL, source = CASE WHEN source = 'bank' THEN 'other' ELSE source END WHERE id IN (${own})`);
}

/**
 * Logs for data that was there before logs existed (or a backup without logs): one "added" line per
 * entry, bank row, Kanks loan / payment, book and independent Perse, at the time it was created.
 */
export async function backfillLogs(tx: Executor) {
  await tx.execute(
    `INSERT OR IGNORE INTO logs (id, at, action, what, place_kind, place_id, place_name, type, amount, category, note, ref_id, ref_at)
     SELECT 'log_' || e.id, e.created_at, 'added',
       CASE WHEN e.ledger_kind = 'book' THEN (CASE e.type WHEN 'in' THEN 'cash_in' ELSE 'cash_out' END)
            WHEN e.source = 'return' THEN 'returned'
            WHEN e.type = 'in' THEN 'cash_added'
            WHEN e.source IS NOT NULL THEN 'cash_removed'
            ELSE 'spend' END,
       e.ledger_kind, e.ledger_id, COALESCE(b.name, p.name), e.type, e.amount, c.name, e.note, e.id, e.at
     FROM entries e
     LEFT JOIN books b ON e.ledger_kind = 'book' AND b.id = e.ledger_id
     LEFT JOIN petty_wallets p ON e.ledger_kind = 'petty' AND p.id = e.ledger_id
     LEFT JOIN categories c ON c.id = e.category_id
     WHERE NOT (e.ledger_kind = 'book' AND e.link_id IS NOT NULL
                AND EXISTS (SELECT 1 FROM entries x WHERE x.id = e.link_id))`,
  );
  await tx.execute(
    `INSERT OR IGNORE INTO logs (id, at, action, what, place_kind, place_id, place_name, type, amount, note, ref_id, ref_at)
     SELECT 'log_' || t.id, t.created_at, 'added',
       CASE t.kind WHEN 'opening' THEN 'opening' WHEN 'deposit' THEN 'deposit' ELSE 'withdraw' END,
       'bank', t.account_id, a.name, t.type, t.amount, t.note, t.id, t.at
     FROM bank_txns t LEFT JOIN bank_accounts a ON a.id = t.account_id
     WHERE t.kind != 'petty'`,
  );
  await tx.execute(
    `INSERT OR IGNORE INTO logs (id, at, action, what, place_kind, place_id, place_name, type, amount, note, ref_id, ref_at)
     SELECT 'log_' || k.id, k.created_at, 'added', k.kind, 'kank', k.person_id, pe.name,
       CASE WHEN (k.kind = 'loan') = (k.dir = 'lent') THEN 'out' ELSE 'in' END, k.amount, k.note, k.id, k.at
     FROM kank_txns k LEFT JOIN kank_people pe ON pe.id = k.person_id
     WHERE k.extra_of IS NULL`,
  );
  await tx.execute(
    `INSERT OR IGNORE INTO logs (id, at, action, what, place_kind, place_id, place_name, ref_id, ref_at)
     SELECT 'log_' || id, created_at, 'added', 'book', 'book', id, name, id, created_at FROM books`,
  );
  await tx.execute(
    `INSERT OR IGNORE INTO logs (id, at, action, what, place_kind, place_id, place_name, ref_id, ref_at)
     SELECT 'log_' || id, created_at, 'added', 'perse', 'petty', id, name, id, created_at FROM petty_wallets WHERE book_id IS NULL`,
  );
}

async function addColumnIfMissing(tx: Executor, table: string, column: string, type: string) {
  const r = await tx.execute(`PRAGMA table_info(${table})`);
  if (!(r.rows ?? []).some((c: any) => c.name === column)) {
    await tx.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

const CATEGORIES_V2 = `CREATE TABLE IF NOT EXISTS categories (
     id TEXT PRIMARY KEY NOT NULL,
     name TEXT NOT NULL,
     icon TEXT NOT NULL DEFAULT 'tag',
     color TEXT NOT NULL DEFAULT '#7A8794',
     kind TEXT NOT NULL DEFAULT 'out',
     is_default INTEGER NOT NULL DEFAULT 0,
     is_system INTEGER NOT NULL DEFAULT 0,
     hidden INTEGER NOT NULL DEFAULT 0,
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   )`;

export type CategoryKind = 'in' | 'out';

/** Fixed ids so default categories match across phones / backups. Icons are lucide icon keys. */
export const DEFAULT_CATEGORIES: { id: string; name: string; icon: string; color: string; kind: CategoryKind }[] = [
  { id: 'cat_food', name: 'Food', icon: 'utensils', color: '#E8833A', kind: 'out' },
  { id: 'cat_groceries', name: 'Groceries', icon: 'shopping-cart', color: '#3E9B5F', kind: 'out' },
  { id: 'cat_transport', name: 'Transport', icon: 'car', color: '#3B7DD8', kind: 'out' },
  { id: 'cat_fuel', name: 'Fuel', icon: 'fuel', color: '#C9A227', kind: 'out' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'shopping-bag', color: '#D94F7A', kind: 'out' },
  { id: 'cat_bills', name: 'Bills', icon: 'receipt', color: '#8C5BD6', kind: 'out' },
  { id: 'cat_health', name: 'Health', icon: 'heart-pulse', color: '#2BA3A3', kind: 'out' },
  { id: 'cat_salaries', name: 'Salaries', icon: 'users', color: '#3B7DD8', kind: 'out' },
  { id: 'cat_rent', name: 'Rent', icon: 'house', color: '#8C5BD6', kind: 'out' },
  { id: 'cat_other', name: 'Other', icon: 'package', color: '#7A8794', kind: 'out' },
  { id: 'cat_in_sales', name: 'Sales', icon: 'store', color: '#0E7C66', kind: 'in' },
  { id: 'cat_in_payment', name: 'Payment received', icon: 'hand-coins', color: '#3E9B5F', kind: 'in' },
  { id: 'cat_in_salary', name: 'Salary', icon: 'briefcase', color: '#3B7DD8', kind: 'in' },
  { id: 'cat_in_refund', name: 'Refund', icon: 'rotate-ccw', color: '#2BA3A3', kind: 'in' },
  { id: 'cat_in_investment', name: 'Investment', icon: 'trending-up', color: '#C9A227', kind: 'in' },
  { id: 'cat_in_other', name: 'Other income', icon: 'coins', color: '#7A8794', kind: 'in' },
];

const SYSTEM_CATEGORIES = [
  { id: PETTY_CATEGORY_ID, name: 'Wallet', icon: 'wallet', color: '#A76A12', kind: 'out' as CategoryKind },
];

export async function seedDefaults(tx: Executor, opts: { withPrivatePetty?: boolean } = {}) {
  const now = nowISO();
  await tx.execute('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)', ['device_id', uuid()]);
  await tx.execute('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)', ['currency', 'AED']);
  await tx.execute('INSERT OR IGNORE INTO bank_accounts (id, name, created_at) VALUES (?, ?, ?)', [
    MAIN_BANK_ID,
    'Main account',
    now,
  ]);
  if (opts.withPrivatePetty !== false) {
    await tx.execute(
      'INSERT OR IGNORE INTO petty_wallets (id, book_id, name, created_at) VALUES (?, NULL, ?, ?)',
      [PRIVATE_PETTY_ID, 'Wallet', now],
    );
  }
  let order = 0;
  for (const c of DEFAULT_CATEGORIES) {
    await tx.execute(
      `INSERT OR IGNORE INTO categories (id, name, icon, color, kind, is_default, is_system, hidden, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 0, 0, ?, ?)`,
      [c.id, c.name, c.icon, c.color, c.kind, order++, now],
    );
  }
  for (const c of SYSTEM_CATEGORIES) {
    await tx.execute(
      `INSERT OR IGNORE INTO categories (id, name, icon, color, kind, is_default, is_system, hidden, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, 0, ?, ?)`,
      [c.id, c.name, c.icon, c.color, c.kind, order++, now],
    );
  }
}

/** v1 stored emoji icons. Map the known defaults, everything else becomes a tag. */
const V1_ICON_MAP: Record<string, string> = {
  cat_food: 'utensils',
  cat_groceries: 'shopping-cart',
  cat_transport: 'car',
  cat_fuel: 'fuel',
  cat_shopping: 'shopping-bag',
  cat_bills: 'receipt',
  cat_health: 'heart-pulse',
  cat_other: 'package',
};

/** v1 -> v2: the old single petty wallet becomes the private Perse. */
async function migrateV1(tx: Executor) {
  for (const sql of SCHEMA_V2_TABLES) await tx.execute(sql);
  await tx.execute("ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'out'");
  await tx.execute('ALTER TABLE categories ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0');
  await tx.execute("UPDATE categories SET icon = 'tag'");
  for (const [id, icon] of Object.entries(V1_ICON_MAP)) {
    await tx.execute('UPDATE categories SET icon = ? WHERE id = ?', [icon, id]);
  }
  await seedDefaults(tx);
  await tx.execute(
    `INSERT OR IGNORE INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, note, at, source, link_id, created_at, updated_at)
     SELECT id, 'petty', ?, 'in', amount, NULL, note, received_at, 'other', NULL, created_at, created_at FROM topups`,
    [PRIVATE_PETTY_ID],
  );
  await tx.execute(
    `INSERT OR IGNORE INTO entries (id, ledger_kind, ledger_id, type, amount, category_id, note, at, source, link_id, created_at, updated_at)
     SELECT id, 'petty', ?, 'out', amount, category_id, note, spent_at, NULL, NULL, created_at, updated_at FROM expenses`,
    [PRIVATE_PETTY_ID],
  );
  await tx.execute('DROP TABLE IF EXISTS expenses');
  await tx.execute('DROP TABLE IF EXISTS topups');
  await tx.execute('DROP TABLE IF EXISTS wallets');
}

async function migrate() {
  const d = getDb();
  await d.execute('PRAGMA foreign_keys = ON');
  const res = await d.execute('PRAGMA user_version');
  const current = Number((res.rows?.[0] as any)?.user_version ?? 0);

  if (current < 1) {
    await transaction(async tx => {
      await tx.execute(CATEGORIES_V2);
      for (const sql of SCHEMA_V2_TABLES) await tx.execute(sql);
      await seedDefaults(tx);
    });
  } else if (current < 2) {
    await transaction(migrateV1);
  }
  if (current < 3) {
    await transaction(async tx => {
      for (const sql of SCHEMA_V3_KANKS) await tx.execute(sql);
    });
  }
  if (current < 4) {
    await transaction(async tx => {
      for (const sql of SCHEMA_V4_MANAGERS) await tx.execute(sql);
      await addColumnIfMissing(tx, 'entries', 'subcategory_id', 'TEXT');
      await addColumnIfMissing(tx, 'entries', 'person_id', 'TEXT');
      await addColumnIfMissing(tx, 'entries', 'firm_id', 'TEXT');
      await tx.execute('CREATE INDEX IF NOT EXISTS idx_entries_person ON entries(person_id)');
      await tx.execute('CREATE INDEX IF NOT EXISTS idx_entries_firm ON entries(firm_id)');
    });
  }
  if (current < 5) {
    // v5: kank_people.in_kanks = 1 when the person was added from Kanks (shown there even before any loan).
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'kank_people', 'in_kanks', 'INTEGER');
    });
  }
  if (current < 6) {
    // v6: kank_txns.extra_of = the payment this "Extra" loan comes from (paid more than was owed on the other side).
    // The Extra rows themselves are made by syncAllKankExtras() (db/kanks.ts), run at app start.
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'kank_txns', 'extra_of', 'TEXT');
    });
  }
  if (current < 7) {
    // v7: entries.purse_money_id, from a short-lived "purse money" design (each Perse cash-in tracked on its own).
    // No longer used or backed up; the column is left in place so phones that already have it match new installs.
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'entries', 'purse_money_id', 'TEXT');
    });
  }
  if (current < 8) {
    // v8: entries.return_of = the Perse spend a "Returned" entry gives money back for (source 'return').
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'entries', 'return_of', 'TEXT');
      await tx.execute('CREATE INDEX IF NOT EXISTS idx_entries_return_of ON entries(return_of)');
    });
  }
  if (current < 9) {
    // v9: logs (see SCHEMA_V9_LOGS), filled in for what is already there.
    await transaction(async tx => {
      for (const sql of SCHEMA_V9_LOGS) await tx.execute(sql);
      await backfillLogs(tx);
    });
  }
  if (current < 10) {
    // v10: reminders.
    await transaction(async tx => {
      for (const sql of SCHEMA_V10_REMINDERS) await tx.execute(sql);
    });
  }
  if (current < 11) {
    await transaction(renamePerseToWallet);
  }
  if (current < 12) {
    // v12: where a reminder's payment was recorded last time (picked again next time): see db/reminders.ts.
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'reminders', 'pay_kind', 'TEXT');
      await addColumnIfMissing(tx, 'reminders', 'pay_target', 'TEXT');
      await addColumnIfMissing(tx, 'reminders', 'pay_category', 'TEXT');
    });
  }
  if (current < 13) {
    await transaction(unlinkWalletsFromBank);
  }
  if (current < 14) {
    // v14: Go Dutch.
    await transaction(async tx => {
      for (const sql of SCHEMA_V14_DUTCH) await tx.execute(sql);
    });
  }
  if (current < 15) {
    // v15: Go Dutch group split. dutch_groups.split_mode (NULL = equal); per member pct (typed percent, NULL = automatic),
    // pct_seq (typing order). dutch_expenses.use_group = 1: follows the group split (no dutch_splits rows,
    // worked out when read); NULL / 0: its own split in dutch_splits (all expenses made before v15).
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'dutch_groups', 'split_mode', 'TEXT');
      await addColumnIfMissing(tx, 'dutch_members', 'pct', 'INTEGER');
      await addColumnIfMissing(tx, 'dutch_members', 'pct_seq', 'INTEGER');
      await addColumnIfMissing(tx, 'dutch_expenses', 'use_group', 'INTEGER');
    });
  }
  if (current < 16) {
    // v16: Go Dutch Shares = "whose share are you paying?". covered_by = the member who pays this person's share
    // (they pay 0, the payer one share more): dutch_members (group split) and dutch_splits (an expense's own split).
    await transaction(async tx => {
      await addColumnIfMissing(tx, 'dutch_members', 'covered_by', 'TEXT');
      await addColumnIfMissing(tx, 'dutch_splits', 'covered_by', 'TEXT');
    });
  }
  if (current < 17) {
    // v17: Tasks (groups of to-do lists, tasks nested to any depth).
    await transaction(async tx => {
      for (const sql of SCHEMA_V17_TASKS) await tx.execute(sql);
    });
  }
  if (current < SCHEMA_VERSION) {
    await d.execute(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
}
