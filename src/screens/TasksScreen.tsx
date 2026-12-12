import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createTaskGroup, deleteTaskGroup, listTaskGroups, TaskGroup, updateTaskGroup } from '../db/tasks';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Card, Empty, matches, Screen, SearchBar } from '../components/ui';
import { Icon } from '../components/Icon';
import { Sheet, TextSheet } from '../components/TaskSheets';
import { colors, radius, shadow } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** Tasks (Home tile): the task groups, + to add one; tap a group to see its tasks. */
export function TasksScreen({ navigation }: RootScreenProps<'Tasks'>) {
  const groups = useLiveQuery(() => listTaskGroups());
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<TaskGroup | null>(null);
  const [editing, setEditing] = useState<TaskGroup | null>(null);
  const all = groups ?? [];
  const list = all.filter(g => matches(g.name, q));

  const remove = (g: TaskGroup) => {
    setMenu(null);
    const go = async () => {
      await deleteTaskGroup(g.id);
      await dataChanged();
    };
    if (!g.total) {
      go();
      return;
    }
    Alert.alert(
      'Delete this group?',
      `"${g.name}" and its ${g.total} task${g.total === 1 ? '' : 's'} (subtasks included) will be deleted. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: go },
      ],
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {all.length > 3 ? <SearchBar value={q} onChange={setQ} placeholder="Search task groups" /> : null}
        {groups && all.length === 0 ? (
          <Card>
            <Empty
              icon="list-checks"
              title="No task groups yet"
              text="A group is a to-do list, for example Shopping, Trip prep or Work. Tap + to add one."
            />
          </Card>
        ) : null}
        {all.length > 0 && list.length === 0 ? (
          <Card>
            <Empty icon="search" title="No group found" text={`Nothing matches "${q.trim()}".`} />
          </Card>
        ) : null}
        {list.map(g => {
          const tint = g.color ?? colors.primary;
          const pct = g.total ? g.closed / g.total : 0;
          const finished = g.total > 0 && g.closed === g.total;
          return (
            <Pressable
              key={g.id}
              onPress={() => navigation.navigate('TaskGroup', { id: g.id })}
              onLongPress={() => setMenu(g)}
              style={({ pressed }) => [s.card, pressed && { opacity: 0.9 }]}>
              <View style={[s.icon, { backgroundColor: `${tint}1F` }]}>
                <Icon name={finished ? 'circle-check' : 'list-checks'} size={22} color={tint} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.name} numberOfLines={1}>
                  {g.name}
                </Text>
                <Text style={s.count}>{g.total ? `${g.closed} of ${g.total} done` : 'No tasks yet'}</Text>
                <View style={s.bar}>
                  <View style={[s.barFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: tint }]} />
                </View>
              </View>
              <Pressable onPress={() => setMenu(g)} hitSlop={12} accessibilityLabel="Group options" style={{ padding: 4 }}>
                <Icon name="more-vertical" size={20} color={colors.sub} />
              </Pressable>
            </Pressable>
          );
        })}
        <View style={{ height: 80 }} />
      </Screen>

      <Pressable
        onPress={() => setAdding(true)}
        accessibilityLabel="New task group"
        style={({ pressed }) => [s.fab, { bottom: 24 + insets.bottom }, pressed && { opacity: 0.85 }]}>
        <Icon name="plus" size={28} color="#FFFFFF" strokeWidth={2.8} />
      </Pressable>

      {adding ? (
        <TextSheet
          title="New task group"
          icon="list-checks"
          label="Group name"
          withColor
          saveLabel="Create"
          onClose={() => setAdding(false)}
          onSave={async (name, _n, color) => {
            const id = await createTaskGroup(name, color);
            await dataChanged();
            setAdding(false);
            navigation.navigate('TaskGroup', { id });
          }}
        />
      ) : null}
      {editing ? (
        <TextSheet
          title="Edit group"
          icon="pencil"
          label="Group name"
          initial={editing.name}
          withColor
          initialColor={editing.color}
          onClose={() => setEditing(null)}
          onSave={async (name, _n, color) => {
            await updateTaskGroup(editing.id, name, color);
            await dataChanged();
            setEditing(null);
          }}
        />
      ) : null}
      {menu ? (
        <Sheet title="Task group" sub={menu.name} icon="list-checks" tint={menu.color ?? colors.primary} onClose={() => setMenu(null)}>
          <View style={s.menu}>
            <Pressable
              style={s.item}
              onPress={() => {
                setEditing(menu);
                setMenu(null);
              }}>
              <Icon name="pencil" size={20} color={colors.text} />
              <Text style={s.itemText}>Rename / colour</Text>
            </Pressable>
            <Pressable style={[s.item, s.itemLine]} onPress={() => remove(menu)}>
              <Icon name="trash" size={20} color={colors.danger} />
              <Text style={[s.itemText, { color: colors.danger }]}>Delete group</Text>
            </Pressable>
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    ...shadow,
  },
  icon: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 17, fontWeight: '800', color: colors.text },
  count: { fontSize: 13, color: colors.sub, marginTop: 2 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.bg, marginTop: 8, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  fab: {
    position: 'absolute',
    right: 20,
    width: 62,
    height: 62,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
    shadowOpacity: 0.25,
    elevation: 6,
  },
  menu: { backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', marginBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemText: { fontSize: 15.5, fontWeight: '600', color: colors.text },
});
