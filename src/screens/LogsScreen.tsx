import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { getBook, getEntry, getPettyWallet } from '../db/repo';
import { getKankTxn } from '../db/kanks';
import { getExpense, getGroup } from '../db/dutch';
import { listLogs, LOG_WHAT_LABEL, LogRow, logSearchText } from '../db/logs';
import { useLiveQuery, useStore } from '../store/useStore';
import { Chip, Empty, Loading, SearchBar } from '../components/ui';
import { CalendarModal } from '../components/DateField';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { dayKey, formatDate, formatDayHeader, formatTime, startOfDay } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';

type Kind = 'all' | 'in' | 'out' | 'edited' | 'deleted' | 'returned' | 'loan' | 'payment' | 'dutch_expense' | 'dutch_payment' | 'dutch_group';
const KINDS: { key: Kind; label: string; icon: string }[] = [
  { key: 'all', label: 'All', icon: 'layers' },
  { key: 'in', label: 'Cash in', icon: 'arrow-down-left' },
  { key: 'out', label: 'Cash out', icon: 'arrow-up-right' },
  { key: 'edited', label: 'Edited', icon: 'pencil' },
  { key: 'deleted', label: 'Deleted', icon: 'trash' },
  { key: 'returned', label: 'Returned', icon: 'rotate-ccw' },
];
const KANK_KINDS: { key: Kind; label: string; icon: string }[] = [
  { key: 'all', label: 'All', icon: 'layers' },
  { key: 'loan', label: 'Loans', icon: 'hand-coins' },
  { key: 'payment', label: 'Payments', icon: 'banknote' },
  { key: 'edited', label: 'Edited', icon: 'pencil' },
  { key: 'deleted', label: 'Deleted', icon: 'trash' },
];
const DUTCH_KINDS: { key: Kind; label: string; icon: string }[] = [
  { key: 'all', label: 'All', icon: 'layers' },
  { key: 'dutch_expense', label: 'Expenses', icon: 'receipt' },
  { key: 'dutch_payment', label: 'Payments', icon: 'hand-coins' },
  { key: 'dutch_group', label: 'Groups', icon: 'split' },
  { key: 'edited', label: 'Edited', icon: 'pencil' },
  { key: 'deleted', label: 'Deleted', icon: 'trash' },
];

const fits = (l: LogRow, k: Kind) =>
  k === 'all' ||
  (k === 'in' && l.type === 'in') ||
  (k === 'out' && l.type === 'out') ||
  (k === 'edited' && l.action === 'edited') ||
  (k === 'deleted' && l.action === 'deleted') ||
  (k === 'returned' && l.what === 'returned') ||
  (k === 'loan' && l.what === 'loan') ||
  (k === 'payment' && l.what === 'payment') ||
  ((k === 'dutch_expense' || k === 'dutch_payment' || k === 'dutch_group') && l.what === k);

type Item = { key: string; head: string } | { key: string; log: LogRow };

/** Everything that happened (added / edited / deleted / returned), newest first, with search and a From / To date. */
export function LogsScreen({ navigation, route }: RootScreenProps<'Logs'>) {
  // Home shows everything but Kanks; the Kanks page shows Kanks only.
  const kanks = !!route.params?.kanks;
  // Go Dutch page: Go Dutch only.
  const dutch = !!route.params?.dutch;
  const currency = useStore(s => s.currency);
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');

  const fromISO = from ? startOfDay(from).toISOString() : undefined;
  // To is the whole day: up to the start of the next day.
  const toISO = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).toISOString() : undefined;
  const logs = useLiveQuery(() => listLogs({ from: fromISO, to: toISO, scope: kanks ? 'kanks' : dutch ? 'dutch' : 'main' }), [fromISO, toISO, kanks, dutch]);

  const items = useMemo(() => {
    if (!logs) return null;
    const query = q.trim().toLowerCase();
    const shown = logs.filter(l => fits(l, kind) && (!query || logSearchText(l).toLowerCase().includes(query)));
    const out: Item[] = [];
    let day = '';
    for (const l of shown) {
      const k = dayKey(l.at);
      if (k !== day) {
        day = k;
        out.push({ key: `h_${k}`, head: formatDayHeader(l.at) });
      }
      out.push({ key: l.id, log: l });
    }
    return { list: out, count: shown.length };
  }, [logs, q, kind]);

  const open = async (l: LogRow) => {
    if (l.action === 'deleted' || !l.refId) return;
    if (l.placeKind === 'dutch') {
      if (l.what === 'dutch_payment' || !l.placeId) return;
      if (l.what === 'dutch_expense' && l.placeId && (await getExpense(l.refId))) {
        navigation.navigate('DutchExpense', { groupId: l.placeId, id: l.refId });
      } else if (await getGroup(l.placeId)) navigation.navigate('DutchGroup', { id: l.placeId });
    } else if (l.placeKind === 'kank') {
      if (await getKankTxn(l.refId)) navigation.navigate('KankTxn', { id: l.refId });
    } else if (l.what === 'book') {
      if (await getBook(l.refId)) navigation.navigate('Book', { id: l.refId });
    } else if (l.what === 'perse') {
      if (await getPettyWallet(l.refId)) navigation.navigate('Petty', { id: l.refId });
    } else if (l.placeKind === 'book' || l.placeKind === 'petty') {
      if (await getEntry(l.refId)) navigation.navigate('Entry', { id: l.refId });
    } else if (l.placeKind === 'bank') {
      navigation.navigate('Tabs', { screen: 'Bank' });
    }
  };

  const header = (
    <View>
      <View style={s.range}>
        <DayButton label="From" value={from} onPress={() => setPicking('from')} onClear={() => setFrom(null)} />
        <Icon name="chevron-right" size={18} color={colors.faint} />
        <DayButton label="To" value={to} onPress={() => setPicking('to')} onClear={() => setTo(null)} />
      </View>
      <SearchBar value={q} onChange={setQ} placeholder={kanks ? 'Search person, note, amount' : dutch ? 'Search group, expense, person, amount' : 'Search book, wallet, category, note, amount'} style={{ marginTop: 10 }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} keyboardShouldPersistTaps="handled">
        {(kanks ? KANK_KINDS : dutch ? DUTCH_KINDS : KINDS).map(k => (
          <Chip key={k.key} label={k.label} icon={k.icon} selected={kind === k.key} onPress={() => setKind(k.key)} />
        ))}
      </ScrollView>
      {items ? (
        <Text style={s.count}>
          {items.count} log{items.count === 1 ? '' : 's'}
          {from || to ? `  ·  ${from ? formatDate(from.toISOString()) : 'start'} – ${to ? formatDate(to.toISOString()) : 'today'}` : ''}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {!items ? (
        <Loading />
      ) : (
        <FlatList
          data={items.list}
          keyExtractor={i => i.key}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={header}
          ListEmptyComponent={
            <Empty
              icon="history"
              title="No logs"
              text={q || kind !== 'all' || from || to ? 'Nothing matches. Try another search or dates.' : kanks
                    ? 'Dues loans, payments and changes show up here.'
                    : dutch
                    ? 'Go Dutch groups, expenses and payments show up here.'
                    : 'Cash in, cash out and changes show up here.'}
            />
          }
          renderItem={({ item }) =>
            'head' in item ? (
              <Text style={s.day}>{item.head}</Text>
            ) : (
              <LogLine log={item.log} currency={currency} onPress={() => open(item.log)} />
            )
          }
        />
      )}
      <CalendarModal
        visible={!!picking}
        value={(picking === 'from' ? from : to) ?? startOfDay()}
        accent={kanks ? colors.purple : dutch ? colors.pink : colors.primary}
        onClose={() => setPicking(null)}
        onPick={d => {
          // From after To (or To before From): swap them.
          if (picking === 'from') {
            if (to && d > to) {
              setFrom(to);
              setTo(d);
            } else setFrom(d);
          } else if (from && d < from) {
            setTo(from);
            setFrom(d);
          } else setTo(d);
          setPicking(null);
        }}
      />
    </View>
  );
}

function DayButton({
  label,
  value,
  onPress,
  onClear,
}: {
  label: string;
  value: Date | null;
  onPress: () => void;
  onClear: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.rangeBtn, pressed && { opacity: 0.8 }]}>
      <Text style={s.rangeLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name="calendar" size={15} color={value ? colors.primary : colors.faint} />
        <Text style={[s.rangeValue, !value && { color: colors.faint }]} numberOfLines={1}>
          {value ? formatDate(value.toISOString()) : 'Any day'}
        </Text>
        {value ? (
          <Pressable onPress={onClear} hitSlop={10} accessibilityLabel={`Clear ${label}`}>
            <Icon name="x" size={16} color={colors.sub} />
          </Pressable>
        ) : (
          <Icon name="chevron-down" size={16} color={colors.sub} />
        )}
      </View>
    </Pressable>
  );
}

const ACTION: Record<LogRow['action'], { label: string; color: string; soft: string }> = {
  added: { label: 'Added', color: colors.cashIn, soft: colors.cashInSoft },
  edited: { label: 'Edited', color: colors.blue, soft: colors.blueSoft },
  deleted: { label: 'Deleted', color: colors.danger, soft: colors.dangerSoft },
};

function iconOf(l: LogRow): { name: string; color: string; soft: string } {
  if (l.action === 'deleted') return { name: 'trash', color: colors.danger, soft: colors.dangerSoft };
  if (l.action === 'edited') return { name: 'pencil', color: colors.blue, soft: colors.blueSoft };
  if (l.what === 'returned') return { name: 'rotate-ccw', color: colors.cashIn, soft: colors.cashInSoft };
  if (l.what === 'book') return { name: 'book-open', color: colors.primary, soft: colors.primarySoft };
  if (l.what === 'perse') return { name: 'wallet', color: colors.warn, soft: colors.warnSoft };
  if (l.placeKind === 'kank') return { name: 'hand-coins', color: colors.purple, soft: colors.purpleSoft };
  if (l.what === 'dutch_payment') return { name: 'hand-coins', color: colors.cashIn, soft: colors.cashInSoft };
  if (l.placeKind === 'dutch') return { name: l.what === 'dutch_group' ? 'split' : 'receipt', color: colors.pink, soft: colors.pinkSoft };
  if (l.placeKind === 'bank') return { name: 'landmark', color: colors.bank, soft: colors.bankSoft };
  return l.type === 'in'
    ? { name: 'arrow-down-left', color: colors.cashIn, soft: colors.cashInSoft }
    : { name: 'arrow-up-right', color: colors.cashOut, soft: colors.cashOutSoft };
}

const PLACE: Record<string, string> = { book: 'Book', petty: 'Wallet', bank: 'Bank', kank: 'Dues', dutch: 'Group' };

function LogLine({ log: l, currency, onPress }: { log: LogRow; currency: string; onPress: () => void }) {
  const ic = iconOf(l);
  const act = ACTION[l.action];
  const deleted = l.action === 'deleted';
  const sub = [l.category, l.note?.replace(/\s*\n\s*/g, ' ')].filter(Boolean).join('  ·  ');
  const place = l.what === 'book' || l.what === 'perse' ? null : l.placeName;
  const lines: string[] = [];
  if (l.oldAmount != null && l.amount != null) {
    lines.push(`Amount: ${formatMoney(l.oldAmount, currency)} → ${formatMoney(l.amount, currency)}`);
  }
  if (l.detail) lines.push(...l.detail.split('\n'));
  // The entry's own date, when it is not the day it was logged.
  const refDay = l.refAt && dayKey(l.refAt) !== dayKey(l.at) && l.what !== 'book' && l.what !== 'perse' ? formatDate(l.refAt) : null;

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && !deleted && { opacity: 0.85 }]}>
      <View style={[s.icon, { backgroundColor: ic.soft }]}>
        <Icon name={ic.name} size={19} color={ic.color} strokeWidth={2.4} />
      </View>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={s.title} numberOfLines={1}>
          {LOG_WHAT_LABEL[l.what]}
          {l.what === 'book' || l.what === 'perse' ? `: ${l.placeName ?? ''}` : ''}
        </Text>
        {place ? (
          <Text style={s.place} numberOfLines={1}>
            {PLACE[l.placeKind ?? ''] ? `${PLACE[l.placeKind ?? '']} · ` : ''}
            {place}
          </Text>
        ) : null}
        {sub ? (
          <Text style={s.sub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
        {lines.map((t, i) => (
          <Text key={i} style={s.detail}>
            {t}
          </Text>
        ))}
        {refDay ? <Text style={s.detail}>Date of entry: {refDay}</Text> : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {l.amount != null ? (
          <Text
            style={[
              s.amount,
              { color: deleted ? colors.faint : l.type === 'in' ? colors.cashIn : l.type === 'out' ? colors.cashOut : colors.text },
              deleted && { textDecorationLine: 'line-through' },
            ]}
            numberOfLines={1}>
            {l.type === 'in' ? '+' : l.type === 'out' ? '−' : ''}
            {formatMoney(l.amount, currency)}
          </Text>
        ) : null}
        <View style={[s.tag, { backgroundColor: act.soft }]}>
          <Text style={[s.tagText, { color: act.color }]}>{act.label}</Text>
        </View>
        <Text style={s.time}>{formatTime(l.at)}</Text>
      </View>
    </Pressable>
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
  count: { fontSize: 13, color: colors.sub, marginTop: 6, marginBottom: 2 },
  day: { fontSize: 14, fontWeight: '800', color: colors.sub, marginTop: 14, marginBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
    ...shadow,
  },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 15, fontWeight: '800', color: colors.text },
  place: { fontSize: 13, color: colors.text, fontWeight: '600', marginTop: 2 },
  sub: { fontSize: 13, color: colors.sub, marginTop: 2 },
  detail: { fontSize: 12, color: colors.sub, marginTop: 3, lineHeight: 16 },
  amount: { fontSize: 15, fontWeight: '900' },
  tag: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2, marginTop: 5 },
  tagText: { fontSize: 11, fontWeight: '800' },
  time: { fontSize: 11, color: colors.faint, marginTop: 4 },
});
