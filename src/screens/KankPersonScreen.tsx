import React, { useLayoutEffect, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import {
  getKankPerson,
  KankDir,
  KankLoanView,
  KankPaymentView,
  KankPersonDetail,
  KankSide,
  markKankLoanPaid,
} from '../db/kanks';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Card, Empty, Loading, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { Avatar } from './KanksScreen';
import { colors, radius, shadow } from '../theme';
import { formatMoney, plainCurrency } from '../utils/money';
import { formatDate } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';
import { PinButton } from '../components/PinButton';

/** What each kind of entry is called, from my point of view. */
export const KANK_LABEL = {
  lent: { loan: 'I gave', payment: 'Received', side: 'Owes you', color: colors.cashIn, soft: colors.cashInSoft },
  borrowed: { loan: 'I took', payment: 'Paid back', side: 'You owe', color: colors.cashOut, soft: colors.cashOutSoft },
} as const;

export function KankPersonScreen({ route, navigation }: RootScreenProps<'KankPerson'>) {
  const { id } = route.params;
  const currency = useStore(s => s.currency);
  const d = useLiveQuery(() => getKankPerson(id), [id]);
  const [showSettled, setShowSettled] = useState(false);

  // Header: no title (the name is shown big below). Right: share reminder, export statement, edit.
  const canShare = !!d && (d.lent.balance > 0 || d.borrowed.balance > 0);
  const canExport = !!d && d.history.length > 0;
  const hasExtra = !!d && [...d.lent.payments, ...d.borrowed.payments].some(p => p.extra > 0);
  useLayoutEffect(() => {
    navigation.setOptions({
      title: '',
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ marginRight: 18 }}><PinButton name="KankPerson" params={{ id }} /></View>
          {hasExtra ? (
            <Pressable
              onPress={() => navigation.navigate('KankExtras', { personId: id })}
              hitSlop={10}
              accessibilityLabel="Extra payment history"
              style={{ marginRight: 20 }}>
              <Icon name="history" size={21} color={colors.purple} />
            </Pressable>
          ) : null}
          {canShare && d ? (
            <Pressable
              onPress={() => Share.share({ message: plainCurrency(reminderText(d, currency)) }).catch(() => {})}
              hitSlop={10}
              accessibilityLabel="Share reminder"
              style={{ marginRight: 20 }}>
              <Icon name="share" size={21} color={colors.purple} />
            </Pressable>
          ) : null}
          {canExport ? (
            <Pressable
              onPress={() => navigation.navigate('KanksReport', { personId: id })}
              hitSlop={10}
              accessibilityLabel="Export statement (PDF / Excel)"
              style={{ marginRight: 20 }}>
              <Icon name="file-down" size={21} color={colors.purple} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => navigation.navigate('KankPersonForm', { id })} hitSlop={10} accessibilityLabel="Edit person">
            <Icon name="pencil" size={20} color={colors.text} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, id, d, canShare, canExport, hasExtra, currency]);

  if (d === undefined) return <Loading />;
  if (d === null) {
    return (
      <Screen>
        <Empty icon="users" title="This person was deleted" />
      </Screen>
    );
  }

  // Extra amounts (paid more than was owed) are only counted in the totals: no cards or history lines of their own.
  // Their details are inside the payment, and on the Extra history page (header icon).
  const settledLoans = [...d.lent.loans, ...d.borrowed.loans].filter(l => l.remaining <= 0 && !l.extraOf);
  const open = (side: KankSide) => side.loans.filter(l => l.remaining > 0 && !l.extraOf);
  const history = d.history.filter(t => !t.extraOf);

  const markPaid = (l: KankLoanView) => {
    const verb = l.dir === 'lent' ? 'got back' : 'paid back';
    Alert.alert(
      'Mark as paid?',
      plainCurrency(`Notes that you ${verb} ${formatMoney(l.remaining, currency)} today for the ${formatDate(l.at)} loan.`),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Other date / amount',
          onPress: () => navigation.navigate('KankTxn', { kind: 'payment', dir: l.dir, personId: id, loanId: l.id }),
        },
        {
          text: 'Mark paid',
          onPress: async () => {
            try {
              await markKankLoanPaid(l.id);
              await dataChanged();
            } catch (e: any) {
              Alert.alert('Could not save', e?.message ?? '');
            }
          },
        },
      ],
    );
  };

  const newTxn = (kind: 'loan' | 'payment', dir: KankDir) => navigation.navigate('KankTxn', { kind, dir, personId: id });

  const openTxn = (t: KankLoanView | KankPaymentView) => navigation.navigate('KankTxn', { id: t.id });

  return (
    <Screen>
      <View style={s.head}>
        <Avatar name={d.person.name} size={56} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={s.name}>{d.person.name}</Text>
          {d.person.phone ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
              <Icon name="phone" size={13} color={colors.sub} />
              <Text style={s.phone}>{d.person.phone}</Text>
            </View>
          ) : null}
          {d.person.note ? <Text style={s.phone}>{d.person.note}</Text> : null}
        </View>
      </View>

      <View style={s.summary}>
        <SideTotal side={d.lent} currency={currency} />
        <View style={s.summaryDivider} />
        <SideTotal side={d.borrowed} currency={currency} />
      </View>

      <View style={s.grid}>
        <Act label="I gave" icon="arrow-up-right" color={colors.cashIn} onPress={() => newTxn('loan', 'lent')} />
        <Act
          label="Received"
          icon="arrow-down-left"
          color={colors.cashIn}
          outline
          disabled={d.lent.loans.length === 0}
          onPress={() => newTxn('payment', 'lent')}
        />
        <Act label="I took" icon="arrow-down-left" color={colors.cashOut} onPress={() => newTxn('loan', 'borrowed')} />
        <Act
          label="Paid back"
          icon="arrow-up-right"
          color={colors.cashOut}
          outline
          disabled={d.borrowed.loans.length === 0}
          onPress={() => newTxn('payment', 'borrowed')}
        />
      </View>


      {(['lent', 'borrowed'] as const).map(dir =>
        open(d[dir]).length ? (
          <View key={dir}>
            <SectionTitle
              right={<Text style={[s.sectionAmount, { color: KANK_LABEL[dir].color }]}>{formatMoney(d[dir].balance, currency)}</Text>}>
              {KANK_LABEL[dir].side}
            </SectionTitle>
            {open(d[dir]).map(l => (
              <LoanCard
                key={l.id}
                l={l}
                currency={currency}
                onPress={() => openTxn(l)}
                onPaid={() => markPaid(l)}
                onPart={() => navigation.navigate('KankTxn', { kind: 'payment', dir, personId: id, loanId: l.id })}
              />
            ))}
          </View>
        ) : null,
      )}

      {settledLoans.length ? (
        <>
          <SectionTitle
            right={
              <Pressable onPress={() => setShowSettled(v => !v)} hitSlop={10}>
                <Text style={s.link}>{showSettled ? 'Hide' : `Show ${settledLoans.length}`}</Text>
              </Pressable>
            }>
            Settled
          </SectionTitle>
          {showSettled
            ? settledLoans.map(l => (
                <LoanCard key={l.id} l={l} currency={currency} onPress={() => openTxn(l)} />
              ))
            : null}
        </>
      ) : null}

      <SectionTitle>History</SectionTitle>

      {history.length === 0 ? (
        <Card>
          <Empty icon="hand-coins" title="Nothing yet" text="Use the buttons above to note money given, taken or paid back." />
        </Card>
      ) : (
        <View style={s.list}>
          {history.map(t => (
            <HistoryRow
              key={t.id}
              t={t}
              d={d}
              currency={currency}
              onPress={() => openTxn(t)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

function SideTotal({ side, currency }: { side: KankSide; currency: string }) {
  const L = KANK_LABEL[side.dir];
  const over = side.balance <= 0 && side.extra > 0;
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.sumLabel}>{L.side}</Text>
      <Text style={[s.sumAmount, { color: side.balance > 0 ? L.color : colors.faint }]}>
        {formatMoney(Math.max(0, side.balance), currency)}
      </Text>
      <Text style={s.sumSub}>
        {side.loans.length === 0
          ? 'Nothing yet'
          : over
          ? `${formatMoney(side.extra, currency)} extra added to ${KANK_LABEL[side.dir === 'lent' ? 'borrowed' : 'lent'].side}`
          : `${formatMoney(side.paid, currency)} of ${formatMoney(side.loaned, currency)} paid`}
      </Text>
    </View>
  );
}

function Act({
  label,
  icon,
  color,
  outline,
  disabled,
  onPress,
}: {
  label: string;
  icon: string;
  color: string;
  outline?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <View style={s.actWrap}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [
          s.act,
          outline ? { borderColor: color, borderWidth: 1.5, backgroundColor: colors.card } : { backgroundColor: color },
          disabled && { opacity: 0.35 },
          pressed && { opacity: 0.8 },
        ]}>
        <Icon name={icon} size={17} color={outline ? color : '#FFFFFF'} strokeWidth={2.6} />
        <Text style={[s.actText, { color: outline ? color : '#FFFFFF' }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

function LoanCard({
  l,
  currency,
  onPress,
  onPaid,
  onPart,
}: {
  l: KankLoanView;
  currency: string;
  onPress: () => void;
  onPaid?: () => void;
  onPart?: () => void;
}) {
  const L = KANK_LABEL[l.dir];
  const pct = l.amount ? Math.round((l.paid / l.amount) * 100) : 0;
  const done = l.remaining <= 0;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.loan, pressed && { opacity: 0.85 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={[s.loanIcon, { backgroundColor: done ? colors.bg : L.soft }]}>
          <Icon name={done ? 'circle-check' : 'hand-coins'} size={18} color={done ? colors.faint : L.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.loanTitle}>
            {L.loan} {formatMoney(l.amount, currency)}
          </Text>
          <Text style={s.loanSub} numberOfLines={1}>
            {formatDate(l.at)}
            {l.note ? `  ·  ${l.note}` : ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[s.loanLeft, { color: done ? colors.faint : L.color }]}>
            {done ? 'Paid' : formatMoney(l.remaining, currency)}
          </Text>
          {!done ? <Text style={s.loanSub}>left</Text> : null}
        </View>
      </View>

      <View style={s.bar}>
        <View style={[s.barFill, { width: `${pct}%`, backgroundColor: done ? colors.faint : L.color }]} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={s.loanSub}>
          {l.paid > 0 ? `${formatMoney(l.paid, currency)} paid` : 'Nothing paid yet'}
        </Text>
        {l.dueAt ? (
          <View style={[s.due, l.overdue && { backgroundColor: colors.dangerSoft }]}>
            <Icon name="calendar-clock" size={12} color={l.overdue ? colors.danger : colors.sub} />
            <Text style={[s.dueText, l.overdue && { color: colors.danger }]}>
              {l.overdue ? 'Overdue ' : 'Due '}
              {formatDate(l.dueAt)}
            </Text>
          </View>
        ) : null}
      </View>

      {l.applied.length ? (
        <View style={s.applied}>
          {l.applied.map((a, i) => (
            <Text key={i} style={s.appliedText}>
              • {formatDate(a.at)}: {formatMoney(a.amount, currency)}
              {a.auto ? '  (oldest first)' : ''}
            </Text>
          ))}
        </View>
      ) : null}

      {!done && onPaid ? (
        <View style={s.loanActions}>
          <Pressable onPress={onPart} style={[s.loanBtn, { borderColor: L.color }]} hitSlop={4}>
            <Text style={[s.loanBtnText, { color: L.color }]}>Part paid</Text>
          </Pressable>
          <Pressable onPress={onPaid} style={[s.loanBtn, { backgroundColor: L.color, borderColor: L.color }]} hitSlop={4}>
            <Icon name="check" size={15} color="#FFFFFF" strokeWidth={2.8} />
            <Text style={[s.loanBtnText, { color: '#FFFFFF', marginLeft: 4 }]}>Mark paid</Text>
          </Pressable>
        </View>
      ) : null}
    </Pressable>
  );
}

function HistoryRow({
  t,
  d,
  currency,
  onPress,
}: {
  t: KankLoanView | KankPaymentView;
  d: KankPersonDetail;
  currency: string;
  onPress: () => void;
}) {
  const L = KANK_LABEL[t.dir];
  const isLoan = t.kind === 'loan';
  const loanDate = (loanId: string) => {
    const l = d[t.dir].loans.find(x => x.id === loanId);
    return l ? formatDate(l.at) : '?';
  };
  let detail = t.note ?? '';
  if (!isLoan) {
    const p = t as KankPaymentView;
    const linked = p.applied.map(a => `${loanDate(a.loanId)} ${formatMoney(a.amount, currency)}`).join(', ');
    const moved = KANK_LABEL[t.dir === 'lent' ? 'borrowed' : 'lent'].side;
    detail = [linked && `For ${linked}`, p.extra > 0 && `${formatMoney(p.extra, currency)} extra added to ${moved}`, t.note]
      .filter(Boolean)
      .join('  ·  ');
  }
  // Money in to me is +, money out of me is -.
  const moneyIn = (t.dir === 'lent') !== isLoan;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.hist, pressed && { opacity: 0.7 }]}>
      <View style={[s.histIcon, { backgroundColor: isLoan ? L.soft : colors.bg }]}>
        <Icon name={moneyIn ? 'arrow-down-left' : 'arrow-up-right'} size={17} color={L.color} strokeWidth={2.4} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.histTitle}>{isLoan ? L.loan : L.payment}</Text>
        <Text style={s.loanSub} numberOfLines={2}>
          {formatDate(t.at)}
          {detail ? `  ·  ${detail}` : ''}
        </Text>
      </View>
      <Text style={[s.histAmount, { color: moneyIn ? colors.cashIn : colors.cashOut }]}>
        {moneyIn ? '+' : '-'}
        {formatMoney(t.amount, currency)}
      </Text>
    </Pressable>
  );
}

function reminderText(d: KankPersonDetail, currency: string): string {
  const lines: string[] = [`Hi ${d.person.name},`];
  const today = formatDate(new Date().toISOString());
  for (const dir of ['lent', 'borrowed'] as const) {
    const side = d[dir];
    if (side.balance <= 0) continue;
    lines.push(
      '',
      dir === 'lent'
        ? `As of ${today}, you owe me ${formatMoney(side.balance, currency)}:`
        : `As of ${today}, I owe you ${formatMoney(side.balance, currency)}:`,
    );
    for (const l of side.loans.filter(x => x.remaining > 0)) {
      const part = l.paid > 0 ? ` (paid ${formatMoney(l.paid, currency)}, left ${formatMoney(l.remaining, currency)})` : '';
      // An Extra on "you owe me" came from my overpayment, and the other way round.
      const extra = l.dir === 'lent' ? ' - I paid you extra' : ' - you paid me extra';
      const what = l.extraOf ? extra : l.note ? ` - ${l.note}` : '';
      lines.push(`• ${formatDate(l.at)}: ${formatMoney(l.amount, currency)}${part}${what}`);
    }
  }
  lines.push('', 'Thanks!');
  return lines.join('\n');
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  name: { fontSize: 22, fontWeight: '900', color: colors.text },
  phone: { fontSize: 13, color: colors.sub, marginLeft: 4, marginTop: 2 },
  summary: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    ...shadow,
  },
  summaryDivider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 14 },
  sumLabel: { fontSize: 13, color: colors.sub, fontWeight: '700' },
  sumAmount: { fontSize: 20, fontWeight: '900', marginTop: 4 },
  sumSub: { fontSize: 11, color: colors.sub, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 6 },
  actWrap: { width: '50%', padding: 4 },
  act: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    minHeight: 46,
  },
  actText: { fontSize: 15, fontWeight: '800', marginLeft: 6 },
  sectionAmount: { fontSize: 15, fontWeight: '800' },
  link: { color: colors.purple, fontWeight: '800', fontSize: 14 },
  loan: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, marginBottom: 10, ...shadow },
  loanIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  loanTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  loanSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  loanLeft: { fontSize: 16, fontWeight: '900' },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.bg, marginTop: 12, marginBottom: 6, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  due: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dueText: { fontSize: 11, fontWeight: '700', color: colors.sub, marginLeft: 4 },
  applied: { marginTop: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  appliedText: { fontSize: 12, color: colors.sub, marginBottom: 2 },
  loanActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 },
  loanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginLeft: 8,
  },
  loanBtnText: { fontSize: 13, fontWeight: '800' },
  list: { backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden', ...shadow },
  hist: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  histIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  histTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  histAmount: { fontSize: 15, fontWeight: '800', marginLeft: 8 },
});
