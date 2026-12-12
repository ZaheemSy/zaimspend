import React, { useLayoutEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { addPayment, deletePayment, DutchGroupDetail, getGroup } from '../db/dutch';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Card, Empty, Loading, Screen } from '../components/ui';
import { SlidingTabs } from '../components/SlidingTabs';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { formatMoney } from '../utils/money';
import { formatDate } from '../utils/date';
import { cleanCovers, formatPercent, resolvePercents, sharesFromCovers } from '../dutch/calc';
import type { RootScreenProps } from '../navigation/types';
import { PinButton } from '../components/PinButton';

type Tab = 'expenses' | 'summary' | 'settle';

const MODE: Record<string, string> = { equal: 'Equal', percent: 'Percentage', shares: 'Shares' };

/** One Go Dutch group: Expenses · Summary (paid / share / balance) · Settle up (who pays whom, Mark as paid). */
export function DutchGroupScreen({ navigation, route }: RootScreenProps<'DutchGroup'>) {
  const { id } = route.params;
  const currency = useStore(s => s.currency);
  const g = useLiveQuery(() => getGroup(id), [id]);
  const [tab, setTab] = useState<Tab>('expenses');

  useLayoutEffect(() => {
    navigation.setOptions({
      title: g?.name ?? 'Group',
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
          <PinButton name="DutchGroup" params={{ id }} />
          <Pressable onPress={() => navigation.navigate('DutchShare', { groupId: id })} hitSlop={10} accessibilityLabel="Share report">
            <Icon name="share" size={21} color={colors.pink} />
          </Pressable>
          <Pressable onPress={() => navigation.navigate('DutchGroupForm', { id })} hitSlop={10} accessibilityLabel="Edit group">
            <Icon name="pencil" size={21} color={colors.pink} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, id, g?.name]);

  if (g === undefined) return <Loading />;
  if (!g) return <Empty icon="split" title="Group not found" />;

  const name = (mid: string) => g.members.find(m => m.id === mid)?.name ?? '?';
  const me = g.members.find(m => m.isMe);
  const myBal = g.totals.find(t => t.memberId === me?.id)?.balance ?? 0;
  const money = (v: number) => formatMoney(v, currency);

  return (
    <Screen>
      <View style={s.hero}>
        <View style={{ flex: 1 }}>
          <Text style={s.heroLabel}>Total spent</Text>
          <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>
            {money(g.total)}
          </Text>
          <Text style={s.heroSub}>
            {g.members.length} people · {g.expenses.length} expense{g.expenses.length === 1 ? '' : 's'}
          </Text>
        </View>
        <View style={s.heroDivider} />
        <View style={{ flex: 1 }}>
          <Text style={s.heroLabel}>{myBal > 0 ? 'You get back' : myBal < 0 ? 'You owe' : 'You'}</Text>
          <Text
            style={[s.heroAmount, { color: myBal > 0 ? colors.cashIn : myBal < 0 ? colors.cashOut : colors.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit>
            {myBal ? money(Math.abs(myBal)) : 'Even'}
          </Text>
          <Text style={s.heroSub}>{g.settled ? 'All settled' : g.transfers.length ? `${g.transfers.length} payment${g.transfers.length === 1 ? '' : 's'} to settle` : ' '}</Text>
        </View>
      </View>

      <Pressable
        onPress={() => navigation.navigate('DutchSplit', { groupId: id })}
        style={({ pressed }) => [s.splitCard, pressed && { opacity: 0.85 }]}
        accessibilityLabel="Change group split">
        <Icon name={g.splitMode === 'equal' ? 'equal' : g.splitMode === 'percent' ? 'percent' : 'chart-pie'} size={18} color={colors.pink} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={s.rowTitle}>Split: {MODE[g.splitMode]}</Text>
          <Text style={s.rowSub} numberOfLines={1}>
            {splitText(g)}
          </Text>
        </View>
        <Text style={s.change}>Change</Text>
      </Pressable>

      <SlidingTabs
        tabs={
          [
            { k: 'expenses', label: 'Expenses', icon: 'receipt' },
            { k: 'summary', label: 'Summary', icon: 'users' },
            { k: 'settle', label: 'Settle up', icon: 'hand-coins' },
          ] as const
        }
        value={tab}
        onChange={setTab}
        activeIconColor={colors.pink}
        style={{ marginBottom: 14 }}
      />

      {tab === 'expenses' ? (
        <>
          <Button
            title="Add expense"
            icon="plus"
            color={colors.pink}
            onPress={() => navigation.navigate('DutchExpense', { groupId: id })}
            style={{ marginBottom: 12 }}
          />
          {!g.expenses.length ? (
            <Card>
              <Empty icon="receipt" title="No expenses yet" text="Add each cost as it happens: amount and who paid." />
            </Card>
          ) : (
            g.expenses.map(e => {
              const mine = e.splits.find(x => x.memberId === me?.id)?.amount ?? 0;
              return (
                <Pressable
                  key={e.id}
                  onPress={() => navigation.navigate('DutchExpense', { groupId: id, id: e.id })}
                  style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]}>
                  <View style={[s.rowIcon, { backgroundColor: colors.pinkSoft }]}>
                    <Icon name="receipt" size={18} color={colors.pink} />
                  </View>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {e.title}
                    </Text>
                    <Text style={s.rowSub} numberOfLines={1}>
                      Paid by {name(e.paidBy)} · {e.useGroup ? 'Everyone' : `Own split, ${MODE[e.mode]}`} · {formatDate(e.at)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.rowAmount}>{money(e.amount)}</Text>
                    <Text style={s.rowSub}>{mine ? `Your part ${money(mine)}` : 'Not your part'}</Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </>
      ) : null}

      {tab === 'summary' ? <Summary g={g} money={money} /> : null}

      {tab === 'settle' ? (
        <>
          <Button
            title="Share report"
            icon="share"
            color={colors.pink}
            onPress={() => navigation.navigate('DutchShare', { groupId: id })}
            style={{ marginBottom: 12 }}
          />
          {!g.transfers.length ? (
            <Card>
              <Empty
                icon="check"
                title={g.expenses.length ? 'Everyone is even' : 'Nothing to settle'}
                text={g.expenses.length ? 'No one owes anything.' : 'Add expenses first.'}
              />
            </Card>
          ) : (
            <>
              <Text style={s.note}>
                {g.transfers.length === 1 ? '1 payment left' : `${g.transfers.length} payments left`}. After that everyone is even.
              </Text>
              {g.transfers.map(t => (
                <View key={`${t.from}_${t.to}`} style={s.row}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={s.rowTitle}>
                      {name(t.from)} <Text style={{ color: colors.sub, fontWeight: '600' }}>pays</Text> {name(t.to)}
                    </Text>
                    <Text style={[s.rowAmount, { color: colors.cashOut, marginTop: 2 }]}>{money(t.amount)}</Text>
                  </View>
                  <Button
                    title="Mark as paid"
                    icon="check"
                    color={colors.cashIn}
                    onPress={async () => {
                      await addPayment(id, t.from, t.to, t.amount);
                      await dataChanged();
                    }}
                    style={s.payBtn}
                  />
                </View>
              ))}
            </>
          )}
          {g.payments.length ? (
            <>
              <Text style={s.section}>Paid</Text>
              {g.payments.map(p => (
                <View key={p.id} style={[s.row, { opacity: 0.9 }]}>
                  <View style={[s.rowIcon, { backgroundColor: colors.cashInSoft }]}>
                    <Icon name="check" size={18} color={colors.cashIn} />
                  </View>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {name(p.from)} paid {name(p.to)}
                    </Text>
                    <Text style={s.rowSub}>
                      {money(p.amount)} · {formatDate(p.at)}
                    </Text>
                  </View>
                  <Pressable
                    onPress={async () => {
                      await deletePayment(p.id);
                      await dataChanged();
                    }}
                    hitSlop={10}
                    accessibilityLabel="Undo payment"
                    style={s.undo}>
                    <Icon name="rotate-ccw" size={15} color={colors.sub} />
                    <Text style={s.undoText}>Undo</Text>
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** "Everyone the same" / "Me 50% · Ali 25% · …" / "Me 2 · Ali 1 · …" */
function splitText(g: DutchGroupDetail): string {
  if (g.splitMode === 'equal') return 'Everyone pays the same';
  if (g.splitMode === 'shares') {
    const ids = g.members.map(m => m.id);
    const cov = cleanCovers(ids, Object.fromEntries(g.members.map(m => [m.id, m.coveredBy])));
    const sh = sharesFromCovers(ids, cov);
    const name = (id: string) => g.members.find(m => m.id === id)?.name ?? '?';
    return g.members.map(m => (cov[m.id] ? `${m.name} paid by ${name(cov[m.id])}` : `${m.name} ${sh.get(m.id)}`)).join(' · ');
  }
  const p = resolvePercents(g.members.map(m => ({ memberId: m.id, fixed: m.pct, seq: m.pctSeq })));
  return g.members.map(m => `${m.name} ${formatPercent(p.get(m.id) ?? 0)}%`).join(' · ');
}

function Summary({ g, money }: { g: DutchGroupDetail; money: (v: number) => string }) {
  return (
    <Card style={{ paddingVertical: 6 }}>
      <View style={[s.sumRow, s.sumHead]}>
        <Text style={[s.sumName, s.sumHeadText]}>Person</Text>
        <Text style={[s.sumNum, s.sumHeadText]}>Paid</Text>
        <Text style={[s.sumNum, s.sumHeadText]}>Share</Text>
        <Text style={[s.sumNum, s.sumHeadText]}>Balance</Text>
      </View>
      {g.members.map(m => {
        const t = g.totals.find(x => x.memberId === m.id) ?? { paid: 0, share: 0, balance: 0 };
        return (
          <View key={m.id} style={s.sumRow}>
            <Text style={s.sumName} numberOfLines={1}>
              {m.name}
            </Text>
            <Text style={s.sumNum} numberOfLines={1} adjustsFontSizeToFit>
              {money(t.paid)}
            </Text>
            <Text style={s.sumNum} numberOfLines={1} adjustsFontSizeToFit>
              {money(t.share)}
            </Text>
            <Text
              style={[s.sumNum, { fontWeight: '800', color: t.balance > 0 ? colors.cashIn : t.balance < 0 ? colors.cashOut : colors.sub }]}
              numberOfLines={1}
              adjustsFontSizeToFit>
              {t.balance > 0 ? '+' : t.balance < 0 ? '−' : ''}
              {money(Math.abs(t.balance))}
            </Text>
          </View>
        );
      })}
      <Text style={s.sumFoot}>+ gets money back · − has to give. Payments marked as paid are counted.</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    backgroundColor: colors.pinkSoft,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
  },
  heroDivider: { width: 1, backgroundColor: '#F2C4D4', marginHorizontal: 14 },
  heroLabel: { fontSize: 13, fontWeight: '700', color: colors.sub },
  heroAmount: { fontSize: 22, fontWeight: '900', color: colors.text, marginTop: 4 },
  heroSub: { fontSize: 12, color: colors.sub, marginTop: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 8,
  },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  rowTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  rowSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '800', color: colors.text },
  splitCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 14,
  },
  change: { fontSize: 13, fontWeight: '800', color: colors.pink, marginLeft: 8 },
  payBtn: { paddingHorizontal: 12, paddingVertical: 9, minHeight: 0 },
  note: { fontSize: 13, color: colors.sub, marginBottom: 10 },
  section: { fontSize: 16, fontWeight: '900', color: colors.text, marginTop: 16, marginBottom: 8 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.bg },
  undoText: { fontSize: 13, fontWeight: '700', color: colors.sub },
  sumRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  sumHead: { paddingVertical: 8 },
  sumHeadText: { fontSize: 12, fontWeight: '800', color: colors.sub },
  sumName: { flex: 1.1, fontSize: 14, fontWeight: '800', color: colors.text, marginRight: 6 },
  sumNum: { flex: 1, fontSize: 13, color: colors.text, textAlign: 'right' },
  sumFoot: { fontSize: 12, color: colors.sub, paddingVertical: 10 },
});
