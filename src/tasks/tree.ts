/** Tasks nest to any depth (parent_id). Pure helpers to build the tree, flatten it for a list and count. */

export type TaskStatus = 'open' | 'done' | 'cancelled';

export interface Task {
  id: string;
  groupId: string;
  parentId: string | null;
  title: string;
  note: string | null;
  status: TaskStatus;
  struck: boolean;
  highlight: boolean;
  sortOrder: number;
  doneAt: string | null;
  createdAt: string;
}

/** One row of the flattened tree, as shown on the group page. */
export interface TaskRow {
  task: Task;
  depth: number;
  /** Direct subtasks: how many, and how many are closed (done or cancelled). */
  kids: number;
  kidsClosed: number;
}

export const isClosed = (t: Pick<Task, 'status'>) => t.status !== 'open';

/** Open tasks first, then done / cancelled; each part in the order they were added. */
export function byOrder(a: Task, b: Task): number {
  return Number(isClosed(a)) - Number(isClosed(b)) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);
}

/** parent id ('' = top level) → its direct subtasks, sorted. A task whose parent is gone counts as top level. */
export function childrenMap(tasks: Task[]): Map<string, Task[]> {
  const ids = new Set(tasks.map(t => t.id));
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = t.parentId && ids.has(t.parentId) ? t.parentId : '';
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  for (const list of map.values()) list.sort(byOrder);
  return map;
}

/** The tree as a list in display order; subtasks of a collapsed task are left out. */
export function flattenTasks(tasks: Task[], collapsed: Set<string> = new Set()): TaskRow[] {
  const map = childrenMap(tasks);
  const out: TaskRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const t of map.get(parent) ?? []) {
      if (seen.has(t.id)) continue; // a broken loop in the data must not hang the app
      seen.add(t.id);
      const kids = map.get(t.id) ?? [];
      out.push({ task: t, depth, kids: kids.length, kidsClosed: kids.filter(isClosed).length });
      if (!collapsed.has(t.id)) walk(t.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

/** Every subtask under `id`, at any depth (not `id` itself). */
export function descendantIds(tasks: Pick<Task, 'id' | 'parentId'>[], id: string): string[] {
  const kids = new Map<string, string[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    const list = kids.get(t.parentId);
    if (list) list.push(t.id);
    else kids.set(t.parentId, [t.id]);
  }
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    stack.push(...(kids.get(k) ?? []));
  }
  return out;
}
