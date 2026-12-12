import React, { useLayoutEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { getKankExtraHistory, getKankPerson, KankBalances, KankExtraBlock, KankTxn } from '../db/kanks';
import { useLiveQuery, useStore } from '../store/useStore';
import { Card, Empty, Loading, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { KANK_LABEL } from './KankPersonScreen';
import { colors, radius } from '../theme';
import { formatMoney } from '../utils/money';
import { ddmmyyyy } from '../reports/doc';
import type { RootScreenProps } from '../navigation/types';

/**
 * Extra history: every payment that was more than was owed, with the balances before and after,
 * then what happened next (up to the next extra payment) and where that left things.
 */
export function KankExtrasScreen({ route, navigation }: RootScreenProps<'KankExtras'>) {
  const { personId } = route.params;
  const currency = useStore(s => s.currency);
  const blocks = useLiveQuery(() => getKankExtraHistory(personId), [personId]);
  const person = useLiveQuery(() => getKankPerson(personId), [personId]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: person ? `Extra: ${person.person.name}` : 'Extra payments' });
  }, [navigation, person]);

  if (blocks === undefined) return <Loading />;
  const open = (t: KankTxn) => navigation.navigate('KankTxn', { id: t.id });

  return (
    <Screen>
      {blocks.length === 0 ? (
        <Card>
          <Empty icon="history" title="No extra payments" text="When a payment is more than what is owed, it shows here." />
        </Card>
      ) : (
        blocks.map(b => <Block key={b.payment.id} b={b} currency={currency} onOpen={open} />)
      )}
    </Screen>
  );
}

function Block({ b, currency, onOpen }: { b: KankExtraBlock; currency: string; onOpen: (t: KankTxn) => void }) {
  const m = (n: number) => formatMoney(n, currency);
  const L = KANK_LABEL[b.payment.dir];
  return (
    <Card>
      <Text style={s.date}>{ddmmyyyy(b.payment.at)}</Text>
      <Balances label="Before" v={b.before} currency={currency} />

      <Pressable onPress={() => onOpen(b.payment)} style={({ pressed }) => [s.pay, pressed && { opacity: 0.7 }]}>
        <Text style={[s.payTitle, { color: L.color }]}>{L.payment}</Text>
        <Text style={[s.payAmount, { color: L.color }]}>{m(b.payment.amount)}</Text>
        <Icon name="chevron-right" size={18} color={colors.faint} />
      </Pressable>
      <View style={s.extra}>
        <Icon name="info" size={15} color={colors.warn} />
        <Text style={s.extraText}>
          {m(b.extra)} extra, added to {KANK_LABEL[b.movedTo].side}
        </Text>
      </View>

      <Balances label="After" v={b.after} currency={currency} />

      {b.then.length ? (
        <>
          <Text style={s.thenLabel}>Then</Text>
          {b.then.map(({ txn }) => {
            const T = KANK_LABEL[txn.dir];
            return (
              <Pressable key={txn.id} onPress={() => onOpen(txn)} style={({ pressed }) => [s.thenRow, pressed && { opacity: 0.7 }]}>
                <Text style={s.thenDate}>{ddmmyyyy(txn.at)}</Text>
                <Text style={s.thenWhat}>{txn.kind === 'loan' ? T.loan : T.payment}</Text>
                <Text style={[s.thenAmount, { color: T.color }]}>{m(txn.amount)}</Text>
              </Pressable>
            );
          })}
          <Balances label="Now" v={b.now} currency={currency} strong />
        </>
      ) : null}
    </Card>
  );
}

function Balances({ label, v, currency, strong }: { label: string; v: KankBalances; currency: string; strong?: boolean }) {
  return (
    <View style={[s.bal, strong && s.balStrong]}>
      <Text style={s.balLabel}>{label}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.balLine}>
          Owes you{'  '}
          <Text style={[s.balAmount, { color: v.owesYou > 0 ? colors.cashIn : colors.faint }]}>{formatMoney(v.owesYou, currency)}</Text>
        </Text>
        <Text style={s.balLine}>
          You owe{'  '}
          <Text style={[s.balAmount, { color: v.youOwe > 0 ? colors.cashOut : colors.faint }]}>{formatMoney(v.youOwe, currency)}</Text>
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  date: { fontSize: 17, fontWeight: '900', color: colors.text, marginBottom: 8 },
  bal: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10, marginVertical: 4 },
  balStrong: { backgroundColor: colors.purpleSoft },
  balLabel: { width: 60, fontSize: 13, fontWeight: '800', color: colors.sub },
  balLine: { fontSize: 13, color: colors.sub, lineHeight: 20 },
  balAmount: { fontWeight: '800' },
  pay: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4 },
  payTitle: { flex: 1, fontSize: 15, fontWeight: '800' },
  payAmount: { fontSize: 16, fontWeight: '900', marginRight: 4 },
  extra: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.warnSoft, borderRadius: radius.sm, padding: 10, marginBottom: 4 },
  extraText: { flex: 1, marginLeft: 8, fontSize: 13, fontWeight: '700', color: colors.text },
  thenLabel: { fontSize: 13, fontWeight: '800', color: colors.sub, marginTop: 8, marginBottom: 2 },
  thenRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 4 },
  thenDate: { width: 92, fontSize: 13, color: colors.sub },
  thenWhat: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.text },
  thenAmount: { fontSize: 14, fontWeight: '800' },
});
