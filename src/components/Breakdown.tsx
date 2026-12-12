import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { BreakdownRow, Entry, EntryType, LedgerRef, listEntries } from '../db/repo';
import { useLiveQuery } from '../store/useStore';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { Icon } from './Icon';
import { EntryRow } from './EntryRow';
import { Empty } from './ui';

/** Category-wise totals for one side (cash in or cash out) of a ledger. Tap a row to see its entries. */
export function Breakdown({
  ledger,
  type,
  rows,
  currency,
  onOpenEntry,
}: {
  ledger: LedgerRef;
  type: EntryType;
  rows: BreakdownRow[] | undefined;
  currency: string;
  onOpenEntry: (e: Entry) => void;
}) {
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const list = rows ?? [];
  const total = list.reduce((a, r) => a + r.total, 0);
  const max = Math.max(1, ...list.map(r => r.total));
  const accent = type === 'in' ? colors.cashIn : colors.cashOut;

  return (
    <View>
      <View style={s.head}>
        <Icon name={type === 'in' ? 'arrow-down-left' : 'arrow-up-right'} size={16} color={accent} />
        <Text style={[s.headText, { color: accent }]}>{type === 'in' ? 'Cash in by category' : 'Cash out by category'}</Text>
        <Text style={[s.headTotal, { color: accent }]}>{formatMoney(total, currency)}</Text>
      </View>
      {rows && list.length === 0 ? (
        <Empty icon="chart-pie" title={type === 'in' ? 'No cash in yet' : 'No cash out yet'} />
      ) : null}
      {list.map(r => {
        const expanded = open === r.categoryId;
        return (
          <View key={r.categoryId ?? 'none'}>
            <Pressable
              onPress={() => setOpen(o => (o === r.categoryId ? undefined : r.categoryId))}
              style={[s.bar, expanded && { borderColor: r.color }]}>
              <View style={s.barTop}>
                <View style={[s.dot, { backgroundColor: r.color + '22' }]}>
                  <Icon name={r.icon} size={16} color={r.color} />
                </View>
                <Text style={s.barName} numberOfLines={1}>
                  {r.name}
                  <Text style={s.barCount}>{`  ·  ${r.count}`}</Text>
                </Text>
                <Text style={s.barAmount}>{formatMoney(r.total, currency)}</Text>
              </View>
              <View style={s.track}>
                <View style={[s.fill, { width: `${Math.max((r.total / max) * 100, 2)}%`, backgroundColor: r.color }]} />
              </View>
              <Text style={s.pct}>{total ? Math.round((r.total / total) * 100) : 0}%</Text>
            </Pressable>
            {expanded ? (
              <CategoryEntries ledger={ledger} type={type} categoryId={r.categoryId} currency={currency} onOpen={onOpenEntry} />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function CategoryEntries({
  ledger,
  type,
  categoryId,
  currency,
  onOpen,
}: {
  ledger: LedgerRef;
  type: EntryType;
  categoryId: string | null;
  currency: string;
  onOpen: (e: Entry) => void;
}) {
  const items = useLiveQuery(() => listEntries(ledger, { type, categoryId }), [ledger.kind, ledger.id, type, categoryId]);
  return (
    <View style={s.sub}>
      {(items ?? []).map(e => (
        <EntryRow key={e.id} e={e} currency={currency} onPress={() => onOpen(e)} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginTop: 14, marginBottom: 8 },
  headText: { fontSize: 16, fontWeight: '800', marginLeft: 6, flex: 1 },
  headTotal: { fontSize: 14, fontWeight: '800' },
  bar: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: 'transparent',
    ...shadow,
  },
  barTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  barName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  barCount: { fontSize: 13, fontWeight: '500', color: colors.sub },
  barAmount: { fontSize: 15, fontWeight: '700', color: colors.text },
  track: { height: 8, backgroundColor: '#F1ECE7', borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  pct: { fontSize: 12, color: colors.sub, marginTop: 4, textAlign: 'right' },
  sub: { borderRadius: radius.md, overflow: 'hidden', marginBottom: 12, marginTop: -4 },
});
