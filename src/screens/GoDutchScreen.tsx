import React, { useLayoutEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { listGroups, DutchGroupSummary } from '../db/dutch';
import { useLiveQuery, useStore } from '../store/useStore';
import { Button, Card, Empty, Loading, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { formatMoney } from '../utils/money';
import type { RootScreenProps } from '../navigation/types';
import { PinButton } from '../components/PinButton';

/** Go Dutch: your groups (open first, then settled) and New group. */
export function GoDutchScreen({ navigation }: RootScreenProps<'GoDutch'>) {
  const currency = useStore(s => s.currency);
  const groups = useLiveQuery(() => listGroups());

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ marginRight: 18 }}><PinButton name="GoDutch" params={undefined} /></View>
          <Pressable
            onPress={() => navigation.navigate('Logs', { dutch: true })}
            hitSlop={8}
            accessibilityLabel="Go Dutch log"
            style={({ pressed }) => [s.logPill, pressed && { opacity: 0.75 }]}>
            <Icon name="history" size={16} color={colors.pink} strokeWidth={2.4} />
            <Text style={s.logText}>Log</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation]);

  if (!groups) return <Loading />;
  const open = groups.filter(g => !g.settled);
  const settled = groups.filter(g => g.settled);

  return (
    <Screen>
      <Button title="New group" icon="plus" color={colors.pink} onPress={() => navigation.navigate('DutchGroupForm')} />
      {!groups.length ? (
        <Card style={{ marginTop: 16 }}>
          <Empty
            icon="split"
            title="No groups yet"
            text="Make a group for a trip, a dinner or a shared flat. Add what each person paid, and see who pays whom at the end."
          />
        </Card>
      ) : null}
      {open.length ? <SectionTitle>Open</SectionTitle> : null}
      {open.map(g => (
        <GroupCard key={g.id} g={g} currency={currency} onPress={() => navigation.navigate('DutchGroup', { id: g.id })} />
      ))}
      {settled.length ? <SectionTitle>Settled</SectionTitle> : null}
      {settled.map(g => (
        <GroupCard key={g.id} g={g} currency={currency} onPress={() => navigation.navigate('DutchGroup', { id: g.id })} />
      ))}
    </Screen>
  );
}

function GroupCard({ g, currency, onPress }: { g: DutchGroupSummary; currency: string; onPress: () => void }) {
  const me =
    g.settled || g.myBalance === 0
      ? { text: g.expenseCount ? 'You are even' : 'No expenses yet', color: colors.sub }
      : g.myBalance > 0
      ? { text: `You get back ${formatMoney(g.myBalance, currency)}`, color: colors.cashIn }
      : { text: `You owe ${formatMoney(-g.myBalance, currency)}`, color: colors.cashOut };
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
      <View style={[s.icon, { backgroundColor: g.settled ? colors.cashInSoft : colors.pinkSoft }]}>
        <Icon name={g.settled ? 'check' : 'split'} size={20} color={g.settled ? colors.cashIn : colors.pink} strokeWidth={2.4} />
      </View>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={s.name} numberOfLines={1}>
          {g.name}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          {g.memberCount} {g.memberCount === 1 ? 'person' : 'people'} · {g.expenseCount} expense{g.expenseCount === 1 ? '' : 's'}
        </Text>
        <Text style={[s.me, { color: me.color }]} numberOfLines={1}>
          {me.text}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.total}>{formatMoney(g.total, currency)}</Text>
        <Text style={s.sub}>total</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  logPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.pinkSoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 6,
  },
  logText: { color: colors.pink, fontWeight: '800', fontSize: 14, marginLeft: 5 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  me: { fontSize: 13, fontWeight: '700', marginTop: 4 },
  total: { fontSize: 15, fontWeight: '800', color: colors.text },
});
