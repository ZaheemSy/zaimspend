import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { createGroup, deleteGroup, getGroup, ME, MemberInput, updateGroup } from '../db/dutch';
import { listParties } from '../db/parties';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Button, Field, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import type { RootScreenProps } from '../navigation/types';

type Row = MemberInput & { key: string };

/** New group or edit one: name and members ("Me" is always in). People come from the People list; new names are added to it. */
export function DutchGroupFormScreen({ navigation, route }: RootScreenProps<'DutchGroupForm'>) {
  const id = route.params?.id;
  const people = useLiveQuery(() => listParties('person'));
  const [name, setName] = useState('');
  const [members, setMembers] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit group' : 'New group' });
  }, [navigation, id]);

  useEffect(() => {
    if (!id) return;
    getGroup(id).then(g => {
      if (!g) return;
      setName(g.name);
      setMembers(g.members.filter(m => !m.isMe).map(m => ({ key: m.id, id: m.id, personId: m.personId, name: m.name })));
    });
  }, [id]);

  const term = q.trim().toLowerCase();
  const taken = new Set(members.map(m => m.name.toLowerCase()));
  const suggestions = (people ?? [])
    .filter(p => !taken.has(p.name.toLowerCase()) && (!term || p.name.toLowerCase().includes(term)))
    .sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '') || a.name.localeCompare(b.name))
    .slice(0, term ? 6 : 8);
  const exact = (people ?? []).some(p => p.name.toLowerCase() === term) || taken.has(term);

  const add = (m: { personId?: string | null; name: string }) => {
    const n = m.name.trim().replace(/\s+/g, ' ');
    if (!n) return;
    if (n.toLowerCase() === ME.toLowerCase()) return setError('"Me" is already in the group');
    if (taken.has(n.toLowerCase())) return setError(`${n} is already in the group`);
    setMembers(list => [...list, { key: `new_${Date.now()}_${list.length}`, personId: m.personId ?? null, name: n }]);
    setQ('');
    setError(null);
  };

  const save = async () => {
    if (!name.trim()) return setError('Give the group a name');
    setSaving(true);
    try {
      const input = { name, members: members.map(({ key: _k, ...m }) => m) };
      if (id) {
        await updateGroup(id, input);
        await dataChanged();
        navigation.goBack();
      } else {
        const gid = await createGroup(input);
        await dataChanged();
        navigation.replace('DutchGroup', { id: gid });
      }
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id) return;
    Alert.alert(`Delete "${name}"?`, 'Its expenses and payments are deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteGroup(id);
          await dataChanged();
          navigation.popTo('GoDutch');
        },
      },
    ]);
  };

  return (
    <Screen>
      <Field label="Group name" value={name} onChangeText={setName} placeholder="e.g. Goa, Office lunch, Flat" autoFocus={!id} />

      <Text style={s.label}>Members</Text>
      <View style={s.chips}>
        <View style={[s.chip, s.meChip]}>
          <Icon name="user" size={14} color={colors.pink} />
          <Text style={[s.chipText, { color: colors.pink }]}>{ME}</Text>
        </View>
        {members.map(m => (
          <View key={m.key} style={s.chip}>
            <Text style={s.chipText}>{m.name}</Text>
            <Pressable
              onPress={() => setMembers(list => list.filter(x => x.key !== m.key))}
              hitSlop={10}
              accessibilityLabel={`Remove ${m.name}`}>
              <Icon name="x" size={15} color={colors.sub} />
            </Pressable>
          </View>
        ))}
      </View>

      <View style={s.search}>
        <Icon name="user-plus" size={18} color={colors.faint} />
        <TextInput
          value={q}
          onChangeText={t => {
            setQ(t);
            setError(null);
          }}
          placeholder="Add a person: search or type a name"
          placeholderTextColor={colors.faint}
          style={s.searchInput}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={() => {
            if (term && !exact) add({ name: q });
            else if (term && suggestions[0]) add({ personId: suggestions[0].id, name: suggestions[0].name });
          }}
        />
      </View>
      <View style={s.suggest}>
        {term && !exact ? (
          <Pressable onPress={() => add({ name: q })} style={[s.chip, s.addChip]}>
            <Icon name="plus" size={14} color={colors.primary} />
            <Text style={[s.chipText, { color: colors.primary }]}>Add "{q.trim()}"</Text>
          </Pressable>
        ) : null}
        {suggestions.map(p => (
          <Pressable key={p.id} onPress={() => add({ personId: p.id, name: p.name })} style={[s.chip, s.suggestChip]}>
            <Icon name="plus" size={14} color={colors.sub} />
            <Text style={s.chipText}>{p.name}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.hint}>New names are also saved in People.</Text>

      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={id ? 'Save' : 'Create group'} icon="check" color={colors.pink} onPress={save} loading={saving} style={{ marginTop: 16 }} />
      {id ? <Button title="Delete group" kind="danger" icon="trash" onPress={remove} style={{ marginTop: 10 }} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '700', color: colors.sub, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
    marginBottom: 8,
    gap: 6,
  },
  meChip: { backgroundColor: colors.pinkSoft, borderColor: colors.pinkSoft },
  addChip: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  suggestChip: { borderStyle: 'dashed' },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.text },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 12, marginLeft: 8 },
  suggest: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  hint: { fontSize: 12, color: colors.sub, marginTop: 2 },
  error: { color: colors.danger, fontWeight: '700', marginTop: 12 },
});
