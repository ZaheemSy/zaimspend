import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { listPrivatePetties, PrivatePetty } from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import {
  Card,
  Empty,
  matches,
  Screen,
  SearchBar,
  SectionTitle,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PerseHero } from '../components/PerseHero';
import { AddCashModal } from './PurseScreen';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Independent Perse wallets: not attached to any book or account (each entry can still be linked to the bank). */
export function PettyListScreen() {
  const nav = useNavigation<Nav>();
  const currency = useStore(s => s.currency);
  const list = useLiveQuery(() => listPrivatePetties());
  const total = (list ?? []).reduce((a, p) => a + p.balance, 0);
  const [q, setQ] = useState('');
  const [addTo, setAddTo] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const shown = (list ?? []).filter(p => matches(p.name, q));

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <PerseHero
          label="All wallets  ·  Left"
          amount={formatMoney(total, currency)}
          sub={`${list?.length ?? 0} wallet${list?.length === 1 ? '' : 's'}${
            (list?.length ?? 0) === 1 ? '' : 's'
          }, not attached to any book`}
        />

        <SectionTitle>Wallets</SectionTitle>
        {list && list.length > 1 ? (
          <SearchBar value={q} onChange={setQ} placeholder="Search wallets" />
        ) : null}
        {list && list.length > 0 && shown.length === 0 ? (
          <Card>
            <Empty
              icon="search"
              title="No wallets found"
              text={`Nothing matches "${q.trim()}".`}
            />
          </Card>
        ) : null}
        {list && list.length === 0 ? (
          <Card>
            <Empty
              icon="wallet"
              title="No wallets yet"
              text="Add as many as you need, for example My wallet, Wife, Driver. Add cash to each one and track how it is spent."
            />
          </Card>
        ) : null}
        {shown.map(p => (
          <PettyCard
            key={p.id}
            p={p}
            currency={currency}
            onPress={() => nav.navigate('Petty', { id: p.id })}
            onAddCash={() => setAddTo(p.id)}
          />
        ))}
        <AddCashModal pettyId={addTo} onClose={() => setAddTo(null)} />
        <View style={{ height: 80 }} />
      </Screen>

      <Pressable
        onPress={() => nav.navigate('PettyForm')}
        accessibilityLabel="New wallet"
        style={({ pressed }) => [
          s.fab,
          { bottom: 24 + insets.bottom },
          pressed && { opacity: 0.85 },
        ]}
      >
        <Icon name="plus" size={28} color="#FFFFFF" strokeWidth={2.8} />
      </Pressable>
    </View>
  );
}

export function PettyCard({
  p,
  currency,
  onPress,
  onAddCash,
}: {
  p: PrivatePetty;
  currency: string;
  onPress: () => void;
  onAddCash?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]}
    >
      <View style={s.top}>
        <View style={s.iconBox}>
          <Icon name="wallet" size={20} color={colors.warn} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>
            {p.name}
          </Text>
          <Text style={s.sub}>
            {p.count} entr{p.count === 1 ? 'y' : 'ies'}
          </Text>
        </View>
        <Icon name="chevron-right" size={20} color={colors.faint} />
      </View>
      {/* Same layout as a book card: labelled figures in columns */}
      <View style={s.stats}>
        <Stat label="Added" value={formatMoney(p.totalIn, currency)} color={colors.cashIn} />
        <Stat label="Spent" value={formatMoney(p.totalOut, currency)} color={colors.cashOut} />
        {p.removed > 0 ? <Stat label="Removed" value={formatMoney(p.removed, currency)} color={colors.bank} /> : null}
        <Stat label="Left" value={formatMoney(p.balance, currency)} color={p.balance < 0 ? colors.cashOut : colors.text} />
      </View>
      {onAddCash ? (
        <Pressable
          onPress={onAddCash}
          hitSlop={4}
          style={({ pressed }) => [s.addCash, pressed && { opacity: 0.7 }]}
        >
          <Icon name="plus" size={16} color={colors.cashIn} />
          <Text style={s.addCashText}>Add cash</Text>
        </Pressable>
      ) : null}
    </Pressable>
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

const s = StyleSheet.create({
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
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    ...shadow,
  },
  top: { flexDirection: 'row', alignItems: 'center' },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.yellowSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  stats: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  statLabel: { fontSize: 11, color: colors.sub, fontWeight: '600' },
  statValue: { fontSize: 14, fontWeight: '800', marginTop: 2, paddingRight: 6 },
  addCash: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cashInSoft,
    borderRadius: radius.pill,
    paddingVertical: 9,
    marginTop: 12,
  },
  addCashText: {
    color: colors.cashIn,
    fontWeight: '800',
    fontSize: 13,
    marginLeft: 4,
  },
});
