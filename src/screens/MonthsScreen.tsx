import React, { useLayoutEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { booksInPeriod, booksTotals } from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { Card, Empty, Loading, Screen } from '../components/ui';
import { MonthCard } from '../components/MonthCard';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { MONTH_SHORT, ymAdd, ymLabel, ymList, ymMake, ymOf, ymParts, ymRange } from '../utils/month';
import type { RootScreenProps } from '../navigation/types';

/**
 * Month by month (all books together). Opens on the last 5 months; From / To pick any range.
 * Tap a month to see its books.
 */
export function MonthsScreen({ navigation }: RootScreenProps<'Months'>) {
  const currency = useStore(s => s.currency);
  const now = ymOf();
  const [from, setFrom] = useState(ymAdd(now, -4));
  const [to, setTo] = useState(now);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const months = ymList(from, to);
  const data = useLiveQuery(
    () => Promise.all(months.map(async ym => ({ ym, ...(await booksTotals(ymRange(ym).from, ymRange(ym).to)) }))),
    [from, to],
  );

  const set = (which: 'from' | 'to', ym: string) => {
    // From after To: swap them
    if (which === 'from') {
      if (ym > to) {
        setFrom(to);
        setTo(ym);
      } else setFrom(ym);
    } else if (ym < from) {
      setTo(from);
      setFrom(ym);
    } else setTo(ym);
  };

  return (
    <Screen>
      <View style={s.range}>
        <RangeButton label="From" ym={from} onPress={() => setPicking('from')} />
        <Icon name="chevron-right" size={18} color={colors.faint} />
        <RangeButton label="To" ym={to} onPress={() => setPicking('to')} />
      </View>
      <Text style={s.hint}>
        {months.length} month{months.length === 1 ? '' : 's'}, all books together. Tap a month to see its books.
      </Text>

      {!data ? <Loading /> : null}
      {data?.map(m => (
        <MonthCard
          key={m.ym}
          title={ymLabel(m.ym)}
          totalIn={m.totalIn}
          totalOut={m.totalOut}
          currency={currency}
          empty="No entries"
          onPress={() => navigation.navigate('MonthBooks', { ym: m.ym })}
        />
      ))}

      <MonthPickerModal
        visible={!!picking}
        title={picking === 'from' ? 'From month' : 'To month'}
        value={picking === 'from' ? from : to}
        onClose={() => setPicking(null)}
        onPick={ym => {
          if (picking) set(picking, ym);
          setPicking(null);
        }}
      />
    </Screen>
  );
}

function RangeButton({ label, ym, onPress }: { label: string; ym: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.rangeBtn, pressed && { opacity: 0.8 }]}>
      <Text style={s.rangeLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name="calendar" size={15} color={colors.primary} />
        <Text style={s.rangeValue}>{ymLabel(ym)}</Text>
        <Icon name="chevron-down" size={16} color={colors.sub} />
      </View>
    </Pressable>
  );
}

/** Pick a month and its year: ‹ year › and a grid of 12 months. Future months can't be picked. */
function MonthPickerModal({
  visible,
  title,
  value,
  onClose,
  onPick,
}: {
  visible: boolean;
  title: string;
  value: string;
  onClose: () => void;
  onPick: (ym: string) => void;
}) {
  const [year, setYear] = useState(ymParts(value).y);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const key = visible ? value : null;
  if (key !== shownFor) {
    setShownFor(key);
    if (visible) setYear(ymParts(value).y);
  }
  const now = ymOf();
  const nowYear = ymParts(now).y;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <Text style={s.sheetTitle}>{title}</Text>
          <View style={s.yearRow}>
            <Pressable onPress={() => setYear(y => y - 1)} hitSlop={12} style={s.yearNav}>
              <Icon name="chevron-left" size={22} color={colors.text} />
            </Pressable>
            <Text style={s.year}>{year}</Text>
            <Pressable
              onPress={() => setYear(y => Math.min(nowYear, y + 1))}
              hitSlop={12}
              style={[s.yearNav, year >= nowYear && { opacity: 0.3 }]}
              disabled={year >= nowYear}>
              <Icon name="chevron-right" size={22} color={colors.text} />
            </Pressable>
          </View>
          <View style={s.grid}>
            {MONTH_SHORT.map((name, m) => {
              const ym = ymMake(year, m);
              const on = ym === value;
              const future = ym > now;
              return (
                <Pressable
                  key={name}
                  disabled={future}
                  onPress={() => onPick(ym)}
                  style={[s.cell, on && s.cellOn, future && { opacity: 0.3 }]}>
                  <Text style={[s.cellText, on && { color: '#FFFFFF' }]}>{name}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** One month: each book that has entries in it, with its totals. Tap a book to see that month's entries. */
export function MonthBooksScreen({ route, navigation }: RootScreenProps<'MonthBooks'>) {
  const { ym } = route.params;
  const currency = useStore(s => s.currency);
  const { from, to } = ymRange(ym);
  const books = useLiveQuery(() => booksInPeriod(from, to), [ym]);
  const totals = useLiveQuery(() => booksTotals(from, to), [ym]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: ymLabel(ym) });
  }, [navigation, ym]);

  if (!books || !totals) return <Loading />;
  return (
    <Screen>
      <MonthCard totalIn={totals.totalIn} totalOut={totals.totalOut} currency={currency} empty="No entries" />
      {books.length === 0 ? (
        <Card>
          <Empty icon="book-open" title="No entries this month" text={`No book has cash in or cash out in ${ymLabel(ym)}.`} />
        </Card>
      ) : null}
      {books.map(b => {
        const net = b.totalIn - b.totalOut;
        return (
          <Pressable
            key={b.id}
            onPress={() => navigation.navigate('Book', { id: b.id, month: ym })}
            style={({ pressed }) => [s.book, pressed && { opacity: 0.85 }]}>
            <View style={s.bookIcon}>
              <Icon name="book-open" size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.bookName} numberOfLines={1}>
                {b.name}
              </Text>
              <Text style={s.bookSub} numberOfLines={1}>
                <Text style={{ color: colors.cashIn }}>In {formatMoney(b.totalIn, currency)}</Text>
                {'  ·  '}
                <Text style={{ color: colors.cashOut }}>Out {formatMoney(b.totalOut, currency)}</Text>
              </Text>
              <Text style={s.bookSub}>
                {b.count} entr{b.count === 1 ? 'y' : 'ies'}  ·  Net{' '}
                <Text style={{ color: net < 0 ? colors.cashOut : colors.cashIn, fontWeight: '800' }}>
                  {formatMoney(net, currency)}
                </Text>
              </Text>
            </View>
            <Icon name="chevron-right" size={20} color={colors.faint} />
          </Pressable>
        );
      })}
    </Screen>
  );
}

const s = StyleSheet.create({
  range: { flexDirection: 'row', alignItems: 'center' },
  rangeBtn: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginHorizontal: 2,
    ...shadow,
  },
  rangeLabel: { fontSize: 12, color: colors.sub, fontWeight: '700', marginBottom: 4 },
  rangeValue: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text, marginLeft: 6 },
  hint: { fontSize: 13, color: colors.sub, marginTop: 10, marginBottom: 12 },
  overlay: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  sheet: { width: '100%', backgroundColor: colors.card, borderRadius: radius.lg, padding: 18 },
  sheetTitle: { fontSize: 17, fontWeight: '900', color: colors.text, marginBottom: 8 },
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  yearNav: { padding: 6 },
  year: { fontSize: 20, fontWeight: '900', color: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: {
    width: '31%',
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    marginBottom: 8,
    backgroundColor: colors.bg,
  },
  cellOn: { backgroundColor: colors.primary },
  cellText: { fontSize: 15, fontWeight: '700', color: colors.text },
  book: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    ...shadow,
  },
  bookIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  bookName: { fontSize: 16, fontWeight: '800', color: colors.text },
  bookSub: { fontSize: 13, color: colors.sub, marginTop: 2 },
});
