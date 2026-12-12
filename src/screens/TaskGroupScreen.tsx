import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import {
  addTask,
  countSubtasks,
  deleteTask,
  getTaskGroup,
  listTasks,
  setTaskMark,
  setTaskStatus,
  Task,
  updateTask,
} from '../db/tasks';
import { flattenTasks, TaskRow } from '../tasks/tree';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Button, Card, Empty, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { PinButton } from '../components/PinButton';
import { TaskAction, TaskMenu, TextSheet } from '../components/TaskSheets';
import { colors, radius } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** Indent per level; deep levels stop growing so the text keeps room. */
const STEP = 22;
const MAX_INDENT_LEVELS = 6;

type Edit = { kind: 'add'; parent: Task | null } | { kind: 'edit'; task: Task };

/**
 * One task group: tasks with subtasks to any depth. Tap the circle to check; ⋮ (or long press) for cross, strike,
 * highlight, add subtask, edit, delete. ▸ hides / shows a task's subtasks.
 */
export function TaskGroupScreen({ navigation, route }: RootScreenProps<'TaskGroup'>) {
  const { id } = route.params;
  const group = useLiveQuery(() => getTaskGroup(id), [id]);
  const tasks = useLiveQuery(() => listTasks(id), [id]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<Task | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const tint = group?.color ?? colors.primary;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: group?.name ?? 'Tasks',
      headerRight: () => <PinButton name="TaskGroup" params={{ id }} />,
    });
  }, [navigation, group?.name, id]);

  const rows = useMemo(() => flattenTasks(tasks ?? [], collapsed), [tasks, collapsed]);
  const total = tasks?.length ?? 0;
  const closed = (tasks ?? []).filter(t => t.status !== 'open').length;

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      await dataChanged();
    } catch (e: any) {
      Alert.alert('Could not save', e?.message ?? '');
    }
  };

  const remove = async (t: Task) => {
    const n = await countSubtasks(t.id);
    if (!n) {
      run(() => deleteTask(t.id));
      return;
    }
    Alert.alert(
      'Delete this task?',
      `"${t.title}" has ${n} subtask${n === 1 ? '' : 's'} under it. They will all be deleted too. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: `Delete all ${n + 1}`, style: 'destructive', onPress: () => run(() => deleteTask(t.id)) },
      ],
    );
  };

  const pick = (t: Task, a: TaskAction) => {
    setMenu(null);
    if (a === 'check') run(() => setTaskStatus(t.id, t.status === 'done' ? 'open' : 'done'));
    else if (a === 'cross') run(() => setTaskStatus(t.id, t.status === 'cancelled' ? 'open' : 'cancelled'));
    else if (a === 'strike') run(() => setTaskMark(t.id, 'struck', !t.struck));
    else if (a === 'highlight') run(() => setTaskMark(t.id, 'highlight', !t.highlight));
    else if (a === 'subtask') {
      setCollapsed(c => {
        const n = new Set(c);
        n.delete(t.id);
        return n;
      });
      setEdit({ kind: 'add', parent: t });
    } else if (a === 'edit') setEdit({ kind: 'edit', task: t });
    else if (a === 'delete') remove(t);
  };

  const toggleOpen = (tid: string) =>
    setCollapsed(c => {
      const n = new Set(c);
      if (n.has(tid)) n.delete(tid);
      else n.add(tid);
      return n;
    });

  if (group === null) {
    return (
      <Screen>
        <Card>
          <Empty icon="list-checks" title="Group not found" text="It may have been deleted." />
        </Card>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={s.top}>
          <View style={{ flex: 1 }}>
            <Text style={s.topCount}>{total ? `${closed} of ${total} done` : 'No tasks yet'}</Text>
            <View style={s.bar}>
              <View style={[s.barFill, { width: `${total ? Math.round((closed / total) * 100) : 0}%`, backgroundColor: tint }]} />
            </View>
          </View>
        </View>
        <Button title="Add task" icon="plus" color={tint} onPress={() => setEdit({ kind: 'add', parent: null })} />
        <View style={{ height: 12 }} />

        {tasks && !total ? (
          <Card>
            <Empty icon="list-checks" title="Nothing here yet" text="Tap Add task. Each task can have subtasks, and those can have their own." />
          </Card>
        ) : null}

        {rows.map(r => (
          <TaskLine
            key={r.task.id}
            r={r}
            tint={tint}
            open={!collapsed.has(r.task.id)}
            onToggleOpen={() => toggleOpen(r.task.id)}
            onCheck={() => run(() => setTaskStatus(r.task.id, r.task.status === 'open' ? 'done' : 'open'))}
            onMenu={() => setMenu(r.task)}
          />
        ))}
        <View style={{ height: 40 }} />
      </Screen>

      {menu ? <TaskMenu task={menu} onPick={a => pick(menu, a)} onClose={() => setMenu(null)} /> : null}
      {edit ? (
        <TextSheet
          title={edit.kind === 'edit' ? 'Edit task' : edit.parent ? 'Add subtask' : 'Add task'}
          sub={edit.kind === 'add' && edit.parent ? `Under "${edit.parent.title}"` : group?.name}
          icon={edit.kind === 'edit' ? 'pencil' : edit.parent ? 'corner-down-right' : 'plus'}
          label="Task"
          initial={edit.kind === 'edit' ? edit.task.title : ''}
          initialNote={edit.kind === 'edit' ? edit.task.note : ''}
          initialColor={tint}
          withNote
          saveLabel={edit.kind === 'edit' ? 'Save' : 'Add'}
          onClose={() => setEdit(null)}
          onSave={async (title, note) => {
            if (edit.kind === 'edit') await updateTask(edit.task.id, title, note);
            else await addTask(id, edit.parent?.id ?? null, title, note);
            await dataChanged();
            setEdit(null);
          }}
        />
      ) : null}
    </View>
  );
}

function TaskLine({
  r,
  tint,
  open,
  onToggleOpen,
  onCheck,
  onMenu,
}: {
  r: TaskRow;
  tint: string;
  open: boolean;
  onToggleOpen: () => void;
  onCheck: () => void;
  onMenu: () => void;
}) {
  const t = r.task;
  const done = t.status === 'done';
  const cancelled = t.status === 'cancelled';
  const strike = t.struck || done || cancelled;
  const levels = Math.min(r.depth, MAX_INDENT_LEVELS);
  return (
    <View style={[s.lineWrap, { paddingLeft: levels * STEP }]}>
      {/* guide lines for each level above */}
      {Array.from({ length: levels }, (_, i) => (
        <View key={i} style={[s.guide, { left: i * STEP + 10 }]} />
      ))}
      <Pressable
        onLongPress={onMenu}
        onPress={onMenu}
        style={({ pressed }) => [s.line, t.highlight && s.lineHi, pressed && { opacity: 0.9 }]}>
        <Pressable onPress={onCheck} hitSlop={10} accessibilityLabel={done ? 'Uncheck' : 'Check'}>
          <View
            style={[
              s.circle,
              { borderColor: tint },
              done && { backgroundColor: colors.cashIn, borderColor: colors.cashIn },
              cancelled && { backgroundColor: colors.danger, borderColor: colors.danger },
            ]}>
            {done ? <Icon name="check" size={15} color="#FFFFFF" strokeWidth={3.2} /> : null}
            {cancelled ? <Icon name="x" size={15} color="#FFFFFF" strokeWidth={3.2} /> : null}
          </View>
        </Pressable>
        <View style={{ flex: 1 }}>
          {/* key: Android does not apply a line-through added after the first draw, so redraw the text */}
          <Text
            key={strike ? 'struck' : 'plain'}
            style={[
              s.title,
              r.depth > 0 && { fontSize: 15 },
              strike && { textDecorationLine: 'line-through' },
              (done || cancelled) && { color: colors.faint },
            ]}>
            {r.depth > MAX_INDENT_LEVELS ? `${'›'.repeat(Math.min(r.depth - MAX_INDENT_LEVELS, 4))} ` : ''}
            {t.title}
          </Text>
          {t.note ? (
            <Text
              key={strike ? 'struck' : 'plain'}
              style={[s.note, strike && { textDecorationLine: 'line-through' }]}
              numberOfLines={3}>
              {t.note}
            </Text>
          ) : null}
        </View>
        {r.kids ? (
          <Pressable onPress={onToggleOpen} hitSlop={8} style={s.kids} accessibilityLabel={open ? 'Hide subtasks' : 'Show subtasks'}>
            <Text style={s.kidsText}>
              {r.kidsClosed}/{r.kids}
            </Text>
            <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} color={colors.sub} />
          </Pressable>
        ) : null}
        <Pressable onPress={onMenu} hitSlop={10} accessibilityLabel="Task options" style={{ paddingLeft: 2 }}>
          <Icon name="more-vertical" size={19} color={colors.sub} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, paddingHorizontal: 4 },
  topCount: { fontSize: 14, fontWeight: '700', color: colors.sub },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.card, marginTop: 8, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  lineWrap: { position: 'relative' },
  guide: { position: 'absolute', top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: colors.border },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.card,
  },
  lineHi: { backgroundColor: colors.yellowSoft, borderColor: colors.yellow },
  circle: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  note: { fontSize: 13, color: colors.sub, marginTop: 2 },
  kids: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  kidsText: { fontSize: 12, fontWeight: '800', color: colors.sub },
});
