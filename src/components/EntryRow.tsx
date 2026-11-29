import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Entry } from '../db/repo';
import { colors } from '../theme';
import { formatMoney } from '../utils/money';
import { formatDayHeader, formatTime } from '../utils/date';

const formatDayTime = (iso: string) => `${formatDayHeader(iso)}, ${formatTime(iso)}`;
import { Icon } from './Icon';

export function EntryRow({
  e,
  currency,
  onPress,
  context,
}: {
  e: Entry;
  currency: string;
  onPress?: () => void;
  /** Extra label, e.g. the book name on the home screen */
  context?: string;
}) {
  const isIn = e.type === 'in';
  const accent = e.categoryColor ?? (isIn ? colors.cashIn : '#B0B7C0');
  const fallbackTitle = isIn ? 'Cash in' : 'Cash out';
  const tag =
    e.ledgerKind === 'petty' && e.source === 'bank'
      ? 'From main account'
      : e.ledgerKind === 'book' && e.linkId
      ? 'To Perse'
      : null;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
      <View style={[s.icon, { backgroundColor: accent + '22' }]}>
        <Icon name={e.categoryIcon ?? (isIn ? 'arrow-down-left' : 'arrow-up-right')} size={19} color={accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.title} numberOfLines={1}>
          {e.categoryName ?? fallbackTitle}
          {e.subcategoryName ? <Text style={s.subcat}>  ›  {e.subcategoryName}</Text> : null}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
          {tag ? (
            <View style={s.tag}>
              <Icon name="link" size={11} color={colors.warn} />
              <Text style={s.tagText}>{tag}</Text>
            </View>
          ) : null}
          <Text style={s.sub} numberOfLines={2}>
            {context ? `${context}  ·  ` : ''}
            {[e.firmName, e.personName].filter(Boolean).map(n => `${n}  ·  `).join('')}
            {formatDayTime(e.at)}
            {e.note ? `  ·  ${e.note}` : ''}
          </Text>
        </View>
      </View>
      <Text style={[s.amount, { color: isIn ? colors.cashIn : colors.cashOut }]}>
        {isIn ? '+' : '-'}
        {formatMoney(e.amount, currency)}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 14,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 15, fontWeight: '800', color: colors.text },
  subcat: { fontWeight: '600', color: colors.sub },
  sub: { fontSize: 12, color: colors.sub, flexShrink: 1 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.warnSoft,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginRight: 6,
  },
  tagText: { fontSize: 10, color: colors.warn, fontWeight: '700', marginLeft: 3 },
  amount: { fontSize: 15, fontWeight: '800', marginLeft: 8 },
});
