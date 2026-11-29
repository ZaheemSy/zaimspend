/** v1 (single petty wallet) databases are upgraded into the private petty cash. */
jest.mock('@op-engineering/op-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT);
    CREATE TABLE wallets (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'petty', archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE categories (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'x', color TEXT NOT NULL DEFAULT '#7A8794', is_default INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE topups (id TEXT PRIMARY KEY NOT NULL, wallet_id TEXT NOT NULL, amount INTEGER NOT NULL, received_at TEXT NOT NULL, plan_days INTEGER, note TEXT, created_at TEXT NOT NULL);
    CREATE TABLE expenses (id TEXT PRIMARY KEY NOT NULL, wallet_id TEXT NOT NULL, category_id TEXT, amount INTEGER NOT NULL, note TEXT, spent_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO wallets VALUES ('wallet_petty', 'Petty Cash', 'petty', 0, '2026-01-01');
    INSERT INTO categories VALUES ('cat_food', 'Food', 'x', '#E8833A', 1, 0, 0, '2026-01-01');
    INSERT INTO categories VALUES ('custom1', 'Coffee', 'y', '#E8833A', 0, 0, 1, '2026-01-01');
    INSERT INTO topups VALUES ('t1', 'wallet_petty', 50000, '2026-01-02', NULL, NULL, '2026-01-02');
    INSERT INTO expenses VALUES ('e1', 'wallet_petty', 'cat_food', 1500, 'lunch', '2026-01-03', '2026-01-03', '2026-01-03');
    INSERT INTO expenses VALUES ('e2', 'wallet_petty', 'custom1', 500, NULL, '2026-01-03', '2026-01-03', '2026-01-03');
    PRAGMA user_version = 1;
  `);
  const execute = async (sql: string, params: any[] = []) => ({ rows: d.prepare(sql).all(...params) });
  return {
    open: () => ({
      execute,
      transaction: async (fn: (tx: any) => Promise<void>) => {
        d.exec('BEGIN');
        try {
          await fn({ execute });
          d.exec('COMMIT');
        } catch (e) {
          d.exec('ROLLBACK');
          throw e;
        }
      },
    }),
  };
});

import { initDb, PRIVATE_PETTY_ID, query } from '../src/db/database';
import * as repo from '../src/db/repo';

test('v1 data moves into private petty cash', async () => {
  await initDb();
  const s = await repo.getLedgerSummary({ kind: 'petty', id: PRIVATE_PETTY_ID });
  expect(s).toMatchObject({ totalIn: 50000, totalOut: 2000, balance: 48000 });
  const cats = await repo.listCategories();
  expect(cats.find(c => c.id === 'cat_food')?.icon).toBe('utensils');
  expect(cats.find(c => c.id === 'custom1')?.icon).toBe('tag');
  expect(cats.some(c => c.id === 'cat_petty' && c.isSystem)).toBe(true);
  const tables = (await query("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r: any) => r.name);
  expect(tables).not.toContain('expenses');
  expect((await repo.getBank()).isSetup).toBe(false);
});
