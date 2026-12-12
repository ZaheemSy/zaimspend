/**
 * Tasks (Home tile "Tasks"): task groups (to-do lists) holding tasks that nest to any depth (tables from database.ts v17).
 * A task is open, done (check) or cancelled (cross); struck (strike-through only) and highlight are separate marks.
 * Checking / crossing a task also checks / crosses its open subtasks. Deleting a task deletes all its subtasks.
 * Tasks are not money: they change no balance and are not in Logs (they are in the backup).
 */
import { Executor, query, transaction } from './database';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';
import { descendantIds, Task, TaskStatus } from '../tasks/tree';

export type { Task, TaskStatus } from '../tasks/tree';

export interface TaskGroup {
  id: string;
  name: string;
  color: string | null;
  total: number;
  /** Done or cancelled. */
  closed: number;
  createdAt: string;
}

const mapTask = (r: any): Task => ({
  id: r.id,
  groupId: r.group_id,
  parentId: r.parent_id ?? null,
  title: r.title,
  note: r.note ?? null,
  status: (r.status as TaskStatus) || 'open',
  struck: !!r.struck,
  highlight: !!r.highlight,
  sortOrder: Number(r.sort_order ?? 0),
  doneAt: r.done_at ?? null,
  createdAt: r.created_at,
});

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---------- Groups ----------

export async function listTaskGroups(): Promise<TaskGroup[]> {
  const rows = await query(
    `SELECT g.id, g.name, g.color, g.created_at,
            COUNT(t.id) AS total,
            COALESCE(SUM(CASE WHEN t.status IN ('done', 'cancelled') THEN 1 ELSE 0 END), 0) AS closed
       FROM task_groups g LEFT JOIN tasks t ON t.group_id = g.id
      GROUP BY g.id
      ORDER BY g.sort_order, g.created_at`,
  );
  return rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    color: r.color ?? null,
    total: Number(r.total ?? 0),
    closed: Number(r.closed ?? 0),
    createdAt: r.created_at,
  }));
}

export async function getTaskGroup(id: string): Promise<TaskGroup | null> {
  return (await listTaskGroups()).find(g => g.id === id) ?? null;
}

export async function createTaskGroup(name: string, color: string | null = null): Promise<string> {
  const n = clean(name);
  if (!n) throw new Error('Give the group a name');
  const id = uuid();
  const now = nowISO();
  const order = Number((await query('SELECT COALESCE(MAX(sort_order), 0) AS m FROM task_groups'))[0]?.m ?? 0) + 1;
  await query('INSERT INTO task_groups (id, name, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
    id,
    n,
    color,
    order,
    now,
    now,
  ]);
  return id;
}

export async function updateTaskGroup(id: string, name: string, color: string | null): Promise<void> {
  const n = clean(name);
  if (!n) throw new Error('Give the group a name');
  await query('UPDATE task_groups SET name = ?, color = ?, updated_at = ? WHERE id = ?', [n, color, nowISO(), id]);
}

/** Deletes the group and every task in it. */
export async function deleteTaskGroup(id: string): Promise<void> {
  await transaction(async tx => {
    await tx.execute('DELETE FROM tasks WHERE group_id = ?', [id]);
    await tx.execute('DELETE FROM task_groups WHERE id = ?', [id]);
  });
}

// ---------- Tasks ----------

/** Every task of a group, flat (build the tree with tasks/tree.ts). */
export async function listTasks(groupId: string): Promise<Task[]> {
  return (await query('SELECT * FROM tasks WHERE group_id = ?', [groupId])).map(mapTask);
}

export async function addTask(groupId: string, parentId: string | null, title: string, note?: string | null): Promise<string> {
  const t = clean(title);
  if (!t) throw new Error('Write the task first');
  const id = uuid();
  const now = nowISO();
  await transaction(async tx => {
    if (parentId) {
      const p = (await tx.execute('SELECT group_id FROM tasks WHERE id = ?', [parentId])).rows?.[0] as any;
      if (!p || p.group_id !== groupId) throw new Error('That task is gone');
    }
    const order =
      Number(
        ((await tx.execute('SELECT COALESCE(MAX(sort_order), 0) AS m FROM tasks WHERE group_id = ? AND parent_id IS ?', [groupId, parentId])).rows?.[0] as any)
          ?.m ?? 0,
      ) + 1;
    await tx.execute(
      `INSERT INTO tasks (id, group_id, parent_id, title, note, status, struck, highlight, sort_order, done_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', 0, 0, ?, NULL, ?, ?)`,
      [id, groupId, parentId, t, note?.trim() || null, order, now, now],
    );
  });
  return id;
}

export async function updateTask(id: string, title: string, note?: string | null): Promise<void> {
  const t = clean(title);
  if (!t) throw new Error('Write the task first');
  await query('UPDATE tasks SET title = ?, note = ?, updated_at = ? WHERE id = ?', [t, note?.trim() || null, nowISO(), id]);
}

async function groupTasks(tx: Executor, id: string): Promise<{ id: string; parentId: string | null; status: string }[] | null> {
  const row = (await tx.execute('SELECT group_id FROM tasks WHERE id = ?', [id])).rows?.[0] as any;
  if (!row) return null;
  const rows = (await tx.execute('SELECT id, parent_id, status FROM tasks WHERE group_id = ?', [row.group_id])).rows ?? [];
  return rows.map((r: any) => ({ id: r.id, parentId: r.parent_id ?? null, status: r.status }));
}

/**
 * Check (done), cross (cancelled) or reopen a task. Done / cancelled also closes its open subtasks the same way;
 * reopening changes only the task itself.
 */
export async function setTaskStatus(id: string, status: TaskStatus): Promise<void> {
  await transaction(async tx => {
    const all = await groupTasks(tx, id);
    if (!all) return;
    const now = nowISO();
    const doneAt = status === 'open' ? null : now;
    await tx.execute('UPDATE tasks SET status = ?, done_at = ?, updated_at = ? WHERE id = ?', [status, doneAt, now, id]);
    if (status === 'open') return;
    const open = new Set(all.filter(t => t.status === 'open').map(t => t.id));
    for (const k of descendantIds(all, id)) {
      if (open.has(k)) await tx.execute('UPDATE tasks SET status = ?, done_at = ?, updated_at = ? WHERE id = ?', [status, doneAt, now, k]);
    }
  });
}

export async function setTaskMark(id: string, mark: 'struck' | 'highlight', on: boolean): Promise<void> {
  await query(`UPDATE tasks SET ${mark === 'struck' ? 'struck' : 'highlight'} = ?, updated_at = ? WHERE id = ?`, [on ? 1 : 0, nowISO(), id]);
}

/** How many subtasks (any depth) deleting this task would also delete. */
export async function countSubtasks(id: string): Promise<number> {
  const row = (await query('SELECT group_id FROM tasks WHERE id = ?', [id]))[0];
  if (!row) return 0;
  const all = (await query('SELECT id, parent_id FROM tasks WHERE group_id = ?', [row.group_id])).map((r: any) => ({
    id: r.id,
    parentId: r.parent_id ?? null,
  }));
  return descendantIds(all, id).length;
}

/** Deletes the task and all its subtasks (any depth). */
export async function deleteTask(id: string): Promise<void> {
  await transaction(async tx => {
    const all = await groupTasks(tx, id);
    if (!all) return;
    for (const k of [id, ...descendantIds(all, id)]) await tx.execute('DELETE FROM tasks WHERE id = ?', [k]);
  });
}
