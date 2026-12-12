import React, { useLayoutEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { KankPersonSummary, listKankPeople } from '../db/kanks';
import { useLiveQuery, useStore } from '../store/useStore';
import { Card, Chip, Empty, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { formatDate } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';
import { PinButton } from '../components/PinButton';

type Filter = 'all' | 'get' | 'give' | 'settled';

/** Kanks: everyone you lent money to or borrowed from. */
export function KanksScreen({ navigation }: RootScreenProps<'Kanks'>) {
  const currency = useStore(s => s.currency);
  const people = useLiveQuery(() => listKankPeople());
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ marginRight: 18 }}><PinButton name="Kanks" params={undefined} /></View>
          <Pressable
            onPress={() => navigation.navigate('Logs', { kanks: true })}
            hitSlop={8}
            accessibilityLabel="Dues log"
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.purpleSoft,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 6,
              marginRight: 18,
              opacity: pressed ? 0.75 : 1,
            })}>
            <Icon name="history" size={16} color={colors.purple} strokeWidth={2.4} />
            <Text style={{ color: colors.purple, fontWeight: '800', fontSize: 14, marginLeft: 5 }}>Log</Text>
          </Pressable>
          <Pressable
            onPress={() => navigation.navigate('KanksReport')}
            hitSlop={10}
            accessibilityLabel="Export report"
            style={{ marginRight: 20 }}>
            <Icon name="file-down" size={22} color={colors.purple} />
          </Pressable>
          <Pressable onPress={() => navigation.navigate('KankPersonForm')} hitSlop={10} accessibilityLabel="Add person">
            <Icon name="user-plus" size={22} color={colors.purple} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation]);

  // The people list is shared with the People manager: Kanks shows those with loans or payments,
  // plus people added from Kanks (no loans yet). A search looks through everyone.
  const list = (people ?? []).filter(p => p.count > 0 || p.inKanks);
  const toGet = list.reduce((s, p) => s + Math.max(0, p.toGet), 0);
  const toGive = list.reduce((s, p) => s + Math.max(0, p.toGive), 0);
  const q = search.trim().toLowerCase();
  const shown = (q ? people ?? [] : list)
    .filter(p => !q || p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q))
    .filter(p =>
      filter === 'get' ? p.toGet > 0 : filter === 'give' ? p.toGive > 0 : filter === 'settled' ? isSettled(p) : true,
    )
    // Open loans (latest first), then "No loans yet", then settled.
    .sort((a, b) => Number(isSettled(a)) - Number(isSettled(b)) || (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
  const count = (f: Filter) =>
    list.filter(p => (f === 'get' ? p.toGet > 0 : f === 'give' ? p.toGive > 0 : isSettled(p))).length;

  return (
    <Screen>
      <View style={s.hero}>
        <View style={s.heroCol}>
          <View style={s.heroLabelRow}>
            <Icon name="arrow-down-left" size={15} color={colors.cashIn} />
            <Text style={s.heroLabel}>To get</Text>
          </View>
          <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(toGet, currency)}</Text>
        </View>
        <View style={s.heroDivider} />
        <View style={s.heroCol}>
          <View style={s.heroLabelRow}>
            <Icon name="arrow-up-right" size={15} color={colors.cashOut} />
            <Text style={s.heroLabel}>To give</Text>
          </View>
          <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(toGive, currency)}</Text>
        </View>
      </View>

      <View style={s.actions}>
        <Action
          label="I gave"
          sub="They borrowed"
          icon="arrow-up-right"
          color={colors.cashIn}
          bg={colors.cashInSoft}
          onPress={() => navigation.navigate('KankTxn', { kind: 'loan', dir: 'lent' })}
        />
        <Action
          label="I took"
          sub="I borrowed"
          icon="arrow-down-left"
          color={colors.cashOut}
          bg={colors.cashOutSoft}
          onPress={() => navigation.navigate('KankTxn', { kind: 'loan', dir: 'borrowed' })}
        />
      </View>

      {list.length > 0 ? (
        <>
          <View style={s.search}>
            <Icon name="search" size={18} color={colors.faint} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search people"
              placeholderTextColor={colors.faint}
              style={s.searchInput}
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={10}>
                <Icon name="x" size={18} color={colors.sub} />
              </Pressable>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip label={`All ${list.length}`} selected={filter === 'all'} color={colors.purple} onPress={() => setFilter('all')} />
            <Chip label={`To get ${count('get')}`} selected={filter === 'get'} color={colors.cashIn} onPress={() => setFilter('get')} />
            <Chip label={`To give ${count('give')}`} selected={filter === 'give'} color={colors.cashOut} onPress={() => setFilter('give')} />
            <Chip label={`Settled ${count('settled')}`} selected={filter === 'settled'} color={colors.sub} onPress={() => setFilter('settled')} />
          </View>
        </>
      ) : null}

      <SectionTitle>People</SectionTitle>
      {people && list.length === 0 && !q ? (
        <Card>
          <Empty
            icon="hand-coins"
            title="No dues yet"
            text="Note money you lend or borrow. Tap I gave or I took above, then record payments as they come back."
          />
        </Card>
      ) : null}
      {people && (list.length > 0 || q) && shown.length === 0 ? (
        <Card>
          <Empty icon="search" title="Nobody here" text="Try another search or filter." />
        </Card>
      ) : null}
      {shown.map(p => (
        <PersonCard key={p.id} p={p} currency={currency} onPress={() => navigation.navigate('KankPerson', { id: p.id })} />
      ))}
    </Screen>
  );
}

/** Settled = had loans, nothing left. People with no loans yet are not "settled". */
function isSettled(p: KankPersonSummary) {
  return p.count > 0 && p.toGet <= 0 && p.toGive <= 0;
}

function Action({
  label,
  sub,
  icon,
  color,
  bg,
  onPress,
}: {
  label: string;
  sub: string;
  icon: string;
  color: string;
  bg: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.action, { backgroundColor: bg }, pressed && { opacity: 0.8 }]}>
      <View style={[s.actionIcon, { backgroundColor: color }]}>
        <Icon name={icon} size={18} color="#FFFFFF" strokeWidth={2.6} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.actionLabel}>{label}</Text>
        <Text style={s.actionSub}>{sub}</Text>
      </View>
      <Icon name="plus" size={18} color={color} strokeWidth={2.6} />
    </Pressable>
  );
}

export function Avatar({ name, size = 42 }: { name: string; size?: number }) {
  const palette = [colors.purple, colors.blue, colors.pink, colors.warn, colors.cashIn, colors.primary];
  const code = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const c = palette[code % palette.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c + '22', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: c, fontWeight: '900', fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase() || '?'}</Text>
    </View>
  );
}

function PersonCard({ p, currency, onPress }: { p: KankPersonSummary; currency: string; onPress: () => void }) {
  const settled = isSettled(p);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]}>
      <Avatar name={p.name} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={s.name} numberOfLines={1}>
            {p.name}
          </Text>
          {p.overdue ? (
            <View style={s.badge}>
              <Text style={s.badgeText}>Overdue</Text>
            </View>
          ) : null}
        </View>
        <Text style={s.sub} numberOfLines={1}>
          {p.count === 0
            ? 'No loans yet'
            : settled
            ? 'All settled'
            : `${p.openLoans} open${p.lastAt ? `  ·  last ${formatDate(p.lastAt)}` : ''}`}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', marginRight: 4 }}>
        {p.toGet > 0 ? <Text style={[s.amount, { color: colors.cashIn }]}>{formatMoney(p.toGet, currency)}</Text> : null}
        {p.toGive > 0 ? <Text style={[s.amount, { color: colors.cashOut }]}>{formatMoney(p.toGive, currency)}</Text> : null}
        {settled ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Icon name="circle-check" size={15} color={colors.faint} />
            <Text style={[s.amountSub, { marginLeft: 4 }]}>Settled</Text>
          </View>
        ) : p.count === 0 ? null : (
          <Text style={s.amountSub}>
            {p.toGet > 0 && p.toGive > 0 ? 'to get / to give' : p.toGet > 0 ? 'owes you' : 'you owe'}
          </Text>
        )}
      </View>
      <Icon name="chevron-right" size={20} color={colors.faint} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    backgroundColor: '#FEF3CB', // same cream yellow as the Home card
    borderRadius: radius.lg,
    paddingVertical: 20,
    paddingHorizontal: 16,
    marginBottom: 12,
    ...shadow,
  },
  heroCol: { flex: 1 },
  heroDivider: { width: StyleSheet.hairlineWidth, backgroundColor: '#D9C78A', marginHorizontal: 14 },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center' },
  heroLabel: { color: colors.sub, fontSize: 13, fontWeight: '700', marginLeft: 5 },
  heroAmount: { color: colors.text, fontSize: 21, fontWeight: '900', marginTop: 6 },
  actions: { flexDirection: 'row', marginHorizontal: -5, marginBottom: 6 },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    padding: 12,
    marginHorizontal: 5,
  },
  actionIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  actionLabel: { fontSize: 15, fontWeight: '800', color: colors.text },
  actionSub: { fontSize: 12, color: colors.sub, marginTop: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    marginTop: 10,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 10, marginLeft: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    ...shadow,
  },
  name: { fontSize: 16, fontWeight: '800', color: colors.text, flexShrink: 1 },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  badge: { backgroundColor: colors.dangerSoft, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2, marginLeft: 6 },
  badgeText: { color: colors.danger, fontSize: 11, fontWeight: '800' },
  amount: { fontSize: 15, fontWeight: '800' },
  amountSub: { fontSize: 11, color: colors.sub, marginTop: 1 },
});
