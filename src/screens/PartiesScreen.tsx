import React, { useLayoutEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createParty, deleteParty, getParty, listParties, PARTY_LABEL, PartySummary, updateParty } from '../db/parties';
import { listEntriesFor } from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Card, Chip, Empty, Field, Loading, Screen, SectionTitle } from '../components/ui';
import { CategoryPicker, SubcategoryPicker } from '../components/CategoryPicker';
import { Icon } from '../components/Icon';
import { EntryRow } from '../components/EntryRow';
import { Avatar } from './KanksScreen';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { formatDate } from '../utils/date';
import { Period, PERIODS, periodRange } from '../utils/period';
import type { RootScreenProps } from '../navigation/types';
import { PinButton } from '../components/PinButton';

type Sort = 'spent' | 'name' | 'recent';

const SORTS: { k: Sort; label: string; icon: string }[] = [
  { k: 'spent', label: 'Most spent', icon: 'arrow-up-right' },
  { k: 'name', label: 'A–Z', icon: 'arrow-down-a-z' },
  { k: 'recent', label: 'Recent', icon: 'history' },
];

/**
 * Firms or People manager: searchable list with a floating + to add. Period pills, sort pills and a category /
 * sub-category filter narrow the totals (e.g. how much at each restaurant this month); a line shows their sum.
 */
export function PartiesScreen({ route, navigation }: RootScreenProps<'Parties'>) {
  const { kind } = route.params;
  const L = PARTY_LABEL[kind];
  const currency = useStore(s => s.currency);
  const [period, setPeriod] = useState<Period>('all');
  const [sort, setSort] = useState<Sort>('spent');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null);
  const filtered = period !== 'all' || !!categoryId;
  const all = useLiveQuery(
    () => listParties(kind, { ...periodRange(period), categoryId, subcategoryId }),
    [kind, period, categoryId, subcategoryId],
  );
  const [q, setQ] = useState('');
  const insets = useSafeAreaInsets();

  useLayoutEffect(() => {
    navigation.setOptions({ title: L.many });
  }, [navigation, L]);

  const term = q.trim().toLowerCase();
  const list = (all ?? [])
    // With a period or category picked, only the ones with entries in it.
    .filter(p => !filtered || p.count > 0)
    .filter(p => !term || p.name.toLowerCase().includes(term) || (p.phone ?? '').includes(term))
    .sort((a, b) =>
      sort === 'spent'
        ? b.totalOut - a.totalOut || a.name.localeCompare(b.name)
        : sort === 'recent'
        ? (b.lastAt ?? '').localeCompare(a.lastAt ?? '') || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name),
    );
  const sumOut = list.reduce((n, p) => n + p.totalOut, 0);
  const sumIn = list.reduce((n, p) => n + p.totalIn, 0);
  const periodLabel = PERIODS.find(x => x.k === period)!.label;

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {all && all.length > 0 ? (
          <View style={s.search}>
            <Icon name="search" size={18} color={colors.faint} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={`Search ${L.many.toLowerCase()}`}
              placeholderTextColor={colors.faint}
              style={s.searchInput}
            />
            {q ? (
              <Pressable onPress={() => setQ('')} hitSlop={10}>
                <Icon name="x" size={18} color={colors.sub} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {all && all.length > 0 ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.pills}>
              {PERIODS.map(x => (
                <Chip key={x.k} label={x.label} icon={x.k === 'all' ? undefined : 'calendar'} selected={period === x.k} onPress={() => setPeriod(x.k)} />
              ))}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.pills}>
              {SORTS.map(x => (
                <Chip key={x.k} label={x.label} icon={x.icon} color={colors.bank} selected={sort === x.k} onPress={() => setSort(x.k)} />
              ))}
            </ScrollView>
            <View style={s.filterRow}>
              <CategoryPicker
                type="out"
                value={categoryId}
                noneLabel="All categories"
                onChange={id => {
                  setCategoryId(id);
                  setSubcategoryId(null);
                }}
              />
              {categoryId ? (
                <View style={{ marginLeft: 8, flexShrink: 1 }}>
                  <SubcategoryPicker categoryId={categoryId} value={subcategoryId} onChange={setSubcategoryId} noneLabel="All sub-categories" />
                </View>
              ) : null}
            </View>
            {list.length > 0 ? (
              <View style={s.totalLine}>
                <Text style={s.totalLabel} numberOfLines={1}>
                  {list.length} {list.length === 1 ? L.one.toLowerCase() : L.many.toLowerCase()}  ·  {periodLabel}
                </Text>
                {sumOut || !sumIn ? <Text style={[s.totalAmount, { color: colors.cashOut }]}>{formatMoney(sumOut, currency)}</Text> : null}
                {sumIn ? <Text style={[s.totalIn, { color: colors.cashIn }]}>In {formatMoney(sumIn, currency)}</Text> : null}
              </View>
            ) : null}
          </>
        ) : null}
        {all && all.length === 0 ? (
          <Card>
            <Empty
              icon={L.icon}
              title={`No ${L.many.toLowerCase()} yet`}
              text={`Tap + to add one, or just type a new ${L.one.toLowerCase()} while adding an entry: it is saved here automatically.`}
            />
          </Card>
        ) : null}
        {all && all.length > 0 && list.length === 0 ? (
          <Card>
            <Empty
              icon="search"
              title="Nothing found"
              text={filtered ? `No ${L.many.toLowerCase()} with entries for this period / category.` : 'Try another search.'}
            />
          </Card>
        ) : null}
        <View style={list.length ? s.list : undefined}>
          {list.map(p => (
            <Row key={p.id} p={p} currency={currency} onPress={() => navigation.navigate('Party', { kind, id: p.id })} />
          ))}
        </View>
        <View style={{ height: 80 }} />
      </Screen>
      <Pressable
        onPress={() => navigation.navigate('PartyForm', { kind })}
        accessibilityLabel={`New ${L.one.toLowerCase()}`}
        style={({ pressed }) => [s.fab, { bottom: 24 + insets.bottom }, pressed && { opacity: 0.85 }]}>
        <Icon name="plus" size={28} color="#FFFFFF" strokeWidth={2.8} />
      </Pressable>
    </View>
  );
}

function Row({ p, currency, onPress }: { p: PartySummary; currency: string; onPress: () => void }) {
  const bits = [
    p.count ? `${p.count} entr${p.count === 1 ? 'y' : 'ies'}` : 'No entries yet',
    p.kankCount ? 'in Dues' : null,
    p.lastAt ? `last ${formatDate(p.lastAt)}` : null,
  ].filter(Boolean);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
      <Avatar name={p.name} size={40} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.name} numberOfLines={1}>
          {p.name}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          {bits.join('  ·  ')}
        </Text>
      </View>
      {p.totalOut ? <Text style={[s.amount, { color: colors.cashOut }]}>{formatMoney(p.totalOut, currency)}</Text> : null}
      <Icon name="chevron-right" size={18} color={colors.faint} />
    </Pressable>
  );
}

/** One firm or person: totals and every entry with them. */
export function PartyScreen({ route, navigation }: RootScreenProps<'Party'>) {
  const { kind, id } = route.params;
  const currency = useStore(s => s.currency);
  const p = useLiveQuery(() => getParty(kind, id), [kind, id]);
  const entries = useLiveQuery(() => listEntriesFor(kind === 'firm' ? 'firm_id' : 'person_id', id), [kind, id]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: p?.name ?? PARTY_LABEL[kind].one,
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ marginRight: 18 }}><PinButton name="Party" params={{ kind, id }} /></View>
          <Pressable onPress={() => navigation.navigate('PartyForm', { kind, id })} hitSlop={10} accessibilityLabel="Edit">
            <Icon name="pencil" size={20} color={colors.text} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, kind, id, p?.name]);

  if (p === undefined) return <Loading />;
  if (p === null) {
    return (
      <Screen>
        <Empty icon={PARTY_LABEL[kind].icon} title="This was deleted" />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={s.head}>
        <Avatar name={p.name} size={56} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={s.bigName}>{p.name}</Text>
          {p.phone ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
              <Icon name="phone" size={13} color={colors.sub} />
              <Text style={[s.sub, { marginLeft: 4 }]}>{p.phone}</Text>
            </View>
          ) : null}
          {p.note ? <Text style={s.sub}>{p.note}</Text> : null}
        </View>
      </View>

      <View style={s.stats}>
        <Stat label="Cash out" value={formatMoney(p.totalOut, currency)} color={colors.cashOut} />
        <View style={s.divider} />
        <Stat label="Cash in" value={formatMoney(p.totalIn, currency)} color={colors.cashIn} />
        <View style={s.divider} />
        <Stat label="Entries" value={String(p.count)} color={colors.text} />
      </View>

      <Button
        title="Export report"
        icon="file-down"
        kind="secondary"
        onPress={() => navigation.navigate('Report', kind === 'firm' ? { firmId: id } : { personId: id })}
        style={{ marginBottom: 8 }}
      />
      {kind === 'person' && p.kankCount ? (
        <Button
          title="Open in Dues"
          icon="hand-coins"
          kind="secondary"
          onPress={() => navigation.navigate('KankPerson', { id })}
          style={{ marginBottom: 4 }}
        />
      ) : null}

      <SectionTitle>Entries</SectionTitle>
      {entries && entries.length === 0 ? (
        <Card>
          <Empty icon="layers" title="No entries yet" text={`Pick ${p.name} when adding a cash in or cash out.`} />
        </Card>
      ) : (
        <View style={s.list}>
          {(entries ?? []).map(e => (
            <EntryRow key={e.id} e={e} currency={currency} context={e.ledgerName} onPress={() => navigation.navigate('Entry', { id: e.id })} />
          ))}
        </View>
      )}
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** Add, edit or delete a firm or person. */
export function PartyFormScreen({ route, navigation }: RootScreenProps<'PartyForm'>) {
  const { kind, id } = route.params;
  const L = PARTY_LABEL[kind];
  const existing = useLiveQuery(() => (id ? getParty(kind, id) : Promise.resolve(null)), [kind, id]);
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? `Edit ${L.one.toLowerCase()}` : `New ${L.one.toLowerCase()}` });
  }, [navigation, id, L]);

  if (id && existing === undefined) return <Loading />;
  // Fields start from the saved values until the user types.
  const v = {
    name: name ?? existing?.name ?? '',
    phone: phone ?? existing?.phone ?? '',
    note: note ?? existing?.note ?? '',
  };

  const save = async () => {
    setSaving(true);
    try {
      if (id) {
        await updateParty(kind, id, v);
        await dataChanged();
        navigation.goBack();
      } else {
        const newId = await createParty(kind, v);
        await dataChanged();
        navigation.replace('Party', { kind, id: newId });
      }
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id || !existing) return;
    const lines = [
      existing.count ? `Its ${existing.count} entr${existing.count === 1 ? 'y keeps' : 'ies keep'} their amounts, without the ${L.one.toLowerCase()}.` : null,
      existing.kankCount ? `Their ${existing.kankCount} Dues loan/payment entr${existing.kankCount === 1 ? 'y is' : 'ies are'} deleted.` : null,
      'This cannot be undone.',
    ].filter(Boolean);
    Alert.alert(`Delete "${existing.name}"?`, lines.join('\n'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteParty(kind, id);
          await dataChanged();
          navigation.popTo('Parties', { kind });
        },
      },
    ]);
  };

  return (
    <Screen>
      <Card>
        <Field
          label="Name"
          value={v.name}
          onChangeText={t => {
            setName(t);
            setError(null);
          }}
          placeholder={kind === 'firm' ? 'e.g. Carrefour, Al Baik' : 'e.g. Ahmed'}
          autoFocus={!id}
        />
        <Field label="Phone (optional)" value={v.phone} onChangeText={setPhone} placeholder="+971…" keyboardType="phone-pad" />
        <Field
          label="Note (optional)"
          value={v.note}
          onChangeText={setNote}
          placeholder={kind === 'firm' ? 'e.g. supplier, branch' : 'e.g. driver, neighbour'}
          multiline
          textAlignVertical="top"
          style={{ minHeight: 88 }}
        />
        {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
        <Button title="Save" icon="check" onPress={save} loading={saving} disabled={!v.name.trim()} />
      </Card>
      {id ? <Button title={`Delete ${L.one.toLowerCase()}`} icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 10, marginLeft: 8 },
  pills: { marginBottom: 6, flexGrow: 0 },
  filterRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  totalLine: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, marginBottom: 8 },
  totalLabel: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.sub },
  totalAmount: { fontSize: 15, fontWeight: '900' },
  totalIn: { fontSize: 12, fontWeight: '700', marginLeft: 8 },
  list: { backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden', ...shadow },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  amount: { fontSize: 14, fontWeight: '800', marginRight: 4 },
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
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  bigName: { fontSize: 22, fontWeight: '900', color: colors.text },
  stats: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, marginBottom: 12, ...shadow },
  divider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 10 },
  statLabel: { fontSize: 12, color: colors.sub, fontWeight: '700' },
  statValue: { fontSize: 16, fontWeight: '900', marginTop: 4 },
});
