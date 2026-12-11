/**
 * Managers: sub-categories, firms and people on entries, run against a real in-memory SQLite (node:sqlite).
 */
jest.mock('@op-engineering/op-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  return {
    open: () => {
      const d = new DatabaseSync(':memory:');
      const execute = async (sql: string, params: any[] = []) => ({ rows: d.prepare(sql).all(...params) });
      return {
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
      };
    },
  };
});

import { initDb, PRIVATE_PETTY_ID } from '../src/db/database';
import * as repo from '../src/db/repo';
import * as parties from '../src/db/parties';
import * as kanks from '../src/db/kanks';

const petty = { kind: 'petty' as const, id: PRIVATE_PETTY_ID };

beforeAll(() => initDb());

test('an entry with category, sub-category, person and firm', async () => {
  const restaurant = await repo.addSubcategory('cat_food', 'Restaurant');
  expect((await repo.addSubcategory('cat_food', ' restaurant ')).id).toBe(restaurant.id);
  const personId = await parties.ensureParty('person', 'Ali');
  const firmId = await parties.ensureParty('firm', 'Al Baik');
  expect(await parties.ensureParty('firm', 'al baik')).toBe(firmId);

  await repo.addEntry({ ...petty, type: 'in', amount: 100000, categoryId: null, fromMain: false });
  const id = await repo.addEntry({
    ...petty,
    type: 'out',
    amount: 10000,
    categoryId: 'cat_food',
    subcategoryId: restaurant.id,
    personId,
    firmId,
  });
  const e = (await repo.getEntry(id))!;
  expect([e.categoryName, e.subcategoryName, e.personName, e.firmName]).toEqual(['Food', 'Restaurant', 'Ali', 'Al Baik']);

  const firm = (await parties.getParty('firm', firmId))!;
  expect([firm.count, firm.totalOut]).toEqual([1, 10000]);
  expect((await repo.listEntriesFor('person_id', personId)).map(x => x.id)).toEqual([id]);

  // Changing the category drops a sub-category that belonged to the old one
  await repo.updateEntry(id, { categoryId: 'cat_transport' });
  expect((await repo.getEntry(id))!.subcategoryId).toBeNull();
  await repo.updateEntry(id, { categoryId: 'cat_food', subcategoryId: restaurant.id, firmId: null });
  expect((await repo.getEntry(id))!.firmId).toBeNull();

  // Deleting a sub-category / person keeps the entry
  await repo.deleteSubcategory(restaurant.id);
  await parties.deleteParty('person', personId);
  const after = (await repo.getEntry(id))!;
  expect([after.amount, after.categoryId, after.subcategoryId, after.personId]).toEqual([10000, 'cat_food', null, null]);
});

test('people are shared with Kanks', async () => {
  const { personId } = await kanks.addKankTxn({ personName: 'Sara', kind: 'loan', dir: 'lent', amount: 500, at: new Date().toISOString() });
  expect(await parties.ensureParty('person', 'SARA')).toBe(personId);
  const sara = (await parties.listParties('person')).find(p => p.id === personId)!;
  expect(sara.kankCount).toBe(1);
  await expect(parties.createParty('person', { name: 'sara' })).rejects.toThrow('already');
});

test('managers are in the backup', async () => {
  const sub = await repo.addSubcategory('cat_food', 'Cafe');
  const firmId = await parties.createParty('firm', { name: 'Carrefour', phone: '123' });
  await repo.addEntry({ ...petty, type: 'out', amount: 300, categoryId: 'cat_food', subcategoryId: sub.id, firmId });
  const snap = await repo.exportAll();
  await repo.replaceAll({ ...snap, subcategories: [], firms: [], entries: [] });
  expect(await parties.listParties('firm')).toEqual([]);
  await repo.replaceAll(snap);
  const f = (await parties.listParties('firm')).find(x => x.id === firmId)!;
  expect([f.name, f.phone, f.count]).toEqual(['Carrefour', '123', 1]);
  expect((await repo.listSubcategories()).map(s => s.name)).toContain('Cafe');
});

test('backup file keeps new categories, sub-categories, people and firms, even unused ones', async () => {
  const cat = await repo.addCategory({ name: 'Pets', icon: 'tag', color: '#123456', kind: 'out' });
  const sub = await repo.addSubcategory(cat.id, 'Vet');
  const personId = await parties.createParty('person', { name: 'Omar', phone: '555', note: 'neighbour' });
  const firmId = await parties.createParty('firm', { name: 'Pet Shop' });
  // Through text, like the real backup file.
  const file = JSON.parse(JSON.stringify(await repo.exportAll()));
  await repo.replaceAll({ ...file, categories: [], subcategories: [], kank_people: [], firms: [], entries: [], kank_txns: [], kank_allocs: [] });
  expect((await repo.listCategories()).find(c => c.id === cat.id)).toBeUndefined();
  await repo.replaceAll(file);
  const c = (await repo.listCategories()).find(x => x.id === cat.id)!;
  expect([c.name, c.color, c.kind]).toEqual(['Pets', '#123456', 'out']);
  expect((await repo.listSubcategories()).find(s => s.id === sub.id)?.categoryId).toBe(cat.id);
  const omar = (await parties.listParties('person')).find(p => p.id === personId)!;
  expect([omar.name, omar.phone, omar.note]).toEqual(['Omar', '555', 'neighbour']);
  expect((await parties.listParties('firm')).map(f => f.id)).toContain(firmId);
});

test('categoryRecency: newly added and recently used come first', async () => {
  const gym = await repo.addCategory({ name: 'Gym recency', kind: 'out' });
  const fee = await repo.addSubcategory(gym.id, 'Monthly fee');
  const r1 = await repo.categoryRecency();
  expect(r1[gym.id] >= r1.cat_food).toBe(true);
  expect(r1[fee.id]).toBeTruthy();

  await new Promise<void>(res => setTimeout(res, 5));
  const book = await repo.createBook('Recency book');
  await repo.addEntry({ kind: 'book', id: book, type: 'out', amount: 100, categoryId: 'cat_food', note: null as any });
  const r2 = await repo.categoryRecency();
  expect(r2.cat_food > r2[gym.id]).toBe(true);
});

test('firms: totals for a period / category, and the ones used with a sub-category first', async () => {
  const book = await repo.createBook('Firm filter book');
  const resto = (await repo.addSubcategory('cat_food', 'Resto filter')).id;
  const abc = await parties.ensureParty('firm', 'ABC Resto');
  const xdf = await parties.ensureParty('firm', 'XDF Resto');
  const fuel = await parties.ensureParty('firm', 'Pump');
  const add = (amount: number, firmId: string, categoryId: string, subcategoryId: string | null, at: string) =>
    repo.addEntry({ kind: 'book', id: book, type: 'out', amount, categoryId, subcategoryId, firmId, at });
  await add(1000, abc, 'cat_food', resto, '2026-11-10T10:00:00.000Z');
  await add(500, abc, 'cat_food', resto, '2026-12-02T10:00:00.000Z');
  await add(800, xdf, 'cat_food', resto, '2026-12-03T10:00:00.000Z');
  await add(300, fuel, 'cat_fuel', null, '2026-12-04T10:00:00.000Z');

  const dec = { from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' };
  const get = async (f: parties.PartyFilter) =>
    Object.fromEntries((await parties.listParties('firm', f)).filter(p => p.count > 0).map(p => [p.name, p.totalOut]));
  expect(await get({ categoryId: 'cat_food', subcategoryId: resto })).toEqual({ 'ABC Resto': 1500, 'XDF Resto': 800 });
  expect(await get({ ...dec, categoryId: 'cat_food', subcategoryId: resto })).toEqual({ 'ABC Resto': 500, 'XDF Resto': 800 });
  expect((await get(dec))['Pump']).toBe(300);

  const used = await parties.partiesUsedWith('firm', 'cat_food', resto);
  expect(Object.keys(used).sort()).toEqual([abc, xdf].sort());
  expect(await parties.partiesUsedWith('firm', null, null)).toEqual({});
});
