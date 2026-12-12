import React, { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Text } from './AppText';
import { ensureParty, listParties, partiesUsedWith, PARTY_LABEL, PartyKind } from '../db/parties';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Icon } from './Icon';
import { useKeyboardLift } from './useKeyboardLift';
import { colors, radius } from '../theme';

/**
 * Optional person / firm for an entry: a field that opens a searchable list.
 * Typing a name that is not in the list adds it to the People / Firms manager straight away.
 * With a category / sub-category, the ones already used with it come first (e.g. restaurants under Food > Restaurant).
 */
export function PartyPicker({
  kind,
  value,
  onChange,
  categoryId = null,
  subcategoryId = null,
}: {
  kind: PartyKind;
  value: string | null;
  onChange: (id: string | null) => void;
  categoryId?: string | null;
  subcategoryId?: string | null;
}) {
  const L = PARTY_LABEL[kind];
  const all = useLiveQuery(() => listParties(kind), [kind]);
  const used = useLiveQuery(
    () => partiesUsedWith(kind, categoryId, subcategoryId),
    [kind, categoryId, subcategoryId],
  );
  const contextName = useStore(st =>
    subcategoryId
      ? st.subcategories.find(x => x.id === subcategoryId)?.name
      : categoryId
      ? st.categories.find(c => c.id === categoryId)?.name
      : undefined,
  );
  const [open, setOpen] = useState(false);
  // Keeps the sheet (and the name being typed) above the keyboard on phones where the pop-up does not shrink.
  const lift = useKeyboardLift(open);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const selected = (all ?? []).find(p => p.id === value);

  const term = q.trim().toLowerCase();
  // Used with this category / sub-category first, then most recently used, then by name.
  const withCtx = used ?? {};
  const list = (all ?? [])
    .filter(p => !term || p.name.toLowerCase().includes(term) || (p.phone ?? '').includes(term))
    .sort(
      (a, b) =>
        (withCtx[b.id] ?? '').localeCompare(withCtx[a.id] ?? '') ||
        (b.lastAt ?? '').localeCompare(a.lastAt ?? '') ||
        a.name.localeCompare(b.name),
    );
  const exact = (all ?? []).some(p => p.name.toLowerCase() === term);

  const close = () => {
    setOpen(false);
    setQ('');
    setError(null);
  };
  const pick = (id: string | null) => {
    onChange(id);
    close();
  };
  const addNew = async () => {
    try {
      const id = await ensureParty(kind, q);
      await dataChanged();
      pick(id);
    } catch (e: any) {
      setError(e?.message ?? 'Could not add');
    }
  };

  return (
    <>
      <Pressable
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={s.field}>
        <Icon name={L.icon} size={18} color={selected ? colors.text : colors.faint} />
        <Text style={[s.fieldText, !selected && { color: colors.faint }]} numberOfLines={1}>
          {selected ? selected.name : `${L.one} (optional)`}
        </Text>
        {selected ? (
          <Pressable onPress={() => onChange(null)} hitSlop={10} accessibilityLabel={`Remove ${L.one.toLowerCase()}`}>
            <Icon name="x" size={18} color={colors.sub} />
          </Pressable>
        ) : (
          <View style={{ transform: [{ rotate: '90deg' }] }}>
            <Icon name="chevron-right" size={18} color={colors.faint} />
          </View>
        )}
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <Pressable style={[s.overlay, { paddingBottom: lift.padding }]} onPress={close} onLayout={lift.onLayout}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <View style={s.head}>
              <Text style={s.title}>Choose {L.one.toLowerCase()}</Text>
              <Pressable onPress={close} hitSlop={10}>
                <Icon name="x" size={22} color={colors.text} />
              </Pressable>
            </View>
            <View style={s.search}>
              <Icon name="search" size={18} color={colors.faint} />
              <TextInput
                value={q}
                onChangeText={t => {
                  setQ(t);
                  setError(null);
                }}
                placeholder={`Search or type a new ${L.one.toLowerCase()}`}
                placeholderTextColor={colors.faint}
                style={s.searchInput}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => (term && !exact ? addNew() : list[0] && pick(list[0].id))}
              />
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 380, flexShrink: 1 }}>
              {term && !exact ? (
                <Pressable onPress={addNew} style={s.row}>
                  <View style={[s.avatar, { backgroundColor: colors.primarySoft }]}>
                    <Icon name="plus" size={18} color={colors.primary} strokeWidth={2.6} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.name, { color: colors.primary }]}>Add "{q.trim()}"</Text>
                    <Text style={s.sub}>Saved to {L.many}</Text>
                  </View>
                </Pressable>
              ) : null}
              {list.map(p => (
                <Pressable key={p.id} onPress={() => pick(p.id)} style={[s.row, p.id === value && { backgroundColor: colors.primarySoft }]}>
                  <View style={s.avatar}>
                    <Text style={s.initial}>{p.name.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>
                      {p.name}
                    </Text>
                    {p.phone || p.count || withCtx[p.id] ? (
                      <Text style={s.sub} numberOfLines={1}>
                        {[
                          withCtx[p.id] && contextName ? `Used with ${contextName}` : null,
                          p.phone,
                          p.count ? `${p.count} entr${p.count === 1 ? 'y' : 'ies'}` : null,
                        ]
                          .filter(Boolean)
                          .join('  ·  ')}
                      </Text>
                    ) : null}
                  </View>
                  {p.id === value ? <Icon name="check" size={18} color={colors.primary} strokeWidth={2.6} /> : null}
                </Pressable>
              ))}
              {all && all.length === 0 && !term ? (
                <Text style={s.empty}>No {L.many.toLowerCase()} yet. Type a name above to add one.</Text>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFDFB',
    marginBottom: 8,
  },
  fieldText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text, marginLeft: 10 },
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', paddingTop: 40 },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 16,
    paddingBottom: 28,
    maxHeight: '100%',
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '900', color: colors.text },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 10, marginLeft: 8 },
  error: { color: colors.danger, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, borderRadius: radius.sm },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  initial: { fontSize: 16, fontWeight: '900', color: colors.sub },
  name: { fontSize: 15, fontWeight: '700', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 1 },
  empty: { color: colors.sub, textAlign: 'center', paddingVertical: 20 },
});
