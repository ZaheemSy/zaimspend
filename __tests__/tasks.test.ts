/**
 * Tasks: groups, nested tasks, check / cross / strike / highlight, delete with subtasks, backup. Real in-memory SQLite.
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

import { initDb } from '../src/db/database';
import * as repo from '../src/db/repo';
import * as tasks from '../src/db/tasks';
import { flattenTasks } from '../src/tasks/tree';

beforeAll(() => initDb());

test('task groups and tasks nested to any depth', async () => {
  const g = await tasks.createTaskGroup('  Trip   prep ');
  expect((await tasks.listTaskGroups()).find(x => x.id === g)?.name).toBe('Trip prep');
  await expect(tasks.createTaskGroup('  ')).rejects.toThrow('name');

  const pack = await tasks.addTask(g, null, 'Pack bags');
  const tickets = await tasks.addTask(g, null, 'Book tickets');
  const clothes = await tasks.addTask(g, pack, 'Clothes');
  const shirts = await tasks.addTask(g, clothes, 'Shirts');
  const socks = await tasks.addTask(g, clothes, 'Socks');
  const blue = await tasks.addTask(g, shirts, 'Blue shirt'); // 4 levels deep
  await expect(tasks.addTask(g, null, ' ')).rejects.toThrow();

  let rows = flattenTasks(await tasks.listTasks(g));
  expect(rows.map(r => `${'-'.repeat(r.depth)}${r.task.title}`)).toEqual([
    'Pack bags',
    '-Clothes',
    '--Shirts',
    '---Blue shirt',
    '--Socks',
    'Book tickets',
  ]);
  // collapsed: its subtasks are hidden
  expect(flattenTasks(await tasks.listTasks(g), new Set([clothes])).map(r => r.task.title)).toEqual(['Pack bags', 'Clothes', 'Book tickets']);

  // check a parent: open subtasks are checked too; a cancelled one stays cancelled
  await tasks.setTaskStatus(socks, 'cancelled');
  await tasks.setTaskStatus(clothes, 'done');
  let by = new Map((await tasks.listTasks(g)).map(t => [t.id, t]));
  expect([clothes, shirts, blue, socks].map(id => by.get(id)!.status)).toEqual(['done', 'done', 'done', 'cancelled']);
  expect(by.get(pack)!.status).toBe('open');
  // reopening changes only that task
  await tasks.setTaskStatus(clothes, 'open');
  by = new Map((await tasks.listTasks(g)).map(t => [t.id, t]));
  expect([clothes, shirts].map(id => by.get(id)!.status)).toEqual(['open', 'done']);

  // closed tasks go to the bottom of their level; counts of direct subtasks
  await tasks.setTaskStatus(pack, 'done');
  rows = flattenTasks(await tasks.listTasks(g));
  expect(rows.filter(r => r.depth === 0).map(r => r.task.title)).toEqual(['Book tickets', 'Pack bags']);
  const clothesRow = rows.find(r => r.task.id === clothes)!;
  expect([clothesRow.kids, clothesRow.kidsClosed]).toEqual([2, 2]);

  // strike and highlight are separate marks
  await tasks.setTaskMark(tickets, 'struck', true);
  await tasks.setTaskMark(tickets, 'highlight', true);
  by = new Map((await tasks.listTasks(g)).map(t => [t.id, t]));
  expect([by.get(tickets)!.struck, by.get(tickets)!.highlight, by.get(tickets)!.status]).toEqual([true, true, 'open']);

  await tasks.updateTask(tickets, 'Book flight tickets', 'Before Friday');
  expect((await tasks.listTasks(g)).find(t => t.id === tickets)!.note).toBe('Before Friday');

  // group counts: done or cancelled out of all
  const info = (await tasks.listTaskGroups()).find(x => x.id === g)!;
  expect([info.total, info.closed]).toEqual([6, 5]);

  // backup keeps tasks and groups
  const snap = await repo.exportAll();
  await repo.replaceAll(JSON.parse(JSON.stringify(snap)));
  expect((await tasks.listTasks(g)).length).toBe(6);

  // delete a parent: all subtasks (any depth) go too
  expect(await tasks.countSubtasks(pack)).toBe(4);
  await tasks.deleteTask(pack);
  expect((await tasks.listTasks(g)).map(t => t.title)).toEqual(['Book flight tickets']);

  // delete a group: its tasks go too
  await tasks.deleteTaskGroup(g);
  expect(await tasks.listTasks(g)).toEqual([]);
  expect((await tasks.listTaskGroups()).find(x => x.id === g)).toBeUndefined();
});
