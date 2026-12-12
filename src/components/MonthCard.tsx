import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { Icon } from './Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';

/**
 * Cash out · Cash in · Net for a month (all books together), with a bar showing how much of the cash in was spent.
 * Used for "This month" on Home and for each month on the Months page.
 */
export function MonthCard({
  totalIn,
  totalOut,
  currency,
  title,
  empty,
  onPress,
}: {
  totalIn: number;
  totalOut: number;
  currency: string;
  /** Shown above the numbers, e.g. "Nov 2026". */
  title?: string;
  /** Text when the month has no entries. */
  empty?: string;
  onPress?: () => void;
}) {
  const net = totalIn - totalOut;
  const pct = totalIn > 0 ? Math.min(100, Math.round((totalOut / totalIn) * 100)) : 0;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
      {title ? (
        <View style={s.head}>
          <Text style={s.title}>{title}</Text>
          {onPress ? <Icon name="chevron-right" size={18} color={colors.faint} /> : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <Stat icon="arrow-up-right" iconColor={colors.primary} label="Cash out" value={formatMoney(totalOut, currency)} />
        <View style={s.divider} />
        <Stat icon="arrow-down-left" iconColor={colors.cashIn} label="Cash in" value={formatMoney(totalIn, currency)} />
        <View style={s.divider} />
        <Stat
          icon="wallet"
          iconColor={colors.blue}
          label="Net"
          value={formatMoney(net, currency)}
          valueColor={net < 0 ? colors.cashOut : colors.cashIn}
        />
      </View>
      <View style={s.progressRow}>
        <View style={s.track}>
          <View style={[s.fill, { width: `${Math.max(pct, totalOut > 0 ? 3 : 0)}%` }]} />
        </View>
        <Text style={s.progressText}>
          {totalIn > 0 ? `${pct}% of cash in` : totalOut > 0 ? 'No cash in' : empty ?? 'All books'}
        </Text>
      </View>
    </Pressable>
  );
}

function Stat({
  icon,
  iconColor,
  label,
  value,
  valueColor = colors.text,
}: {
  icon: string;
  iconColor: string;
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name={icon} size={15} color={iconColor} strokeWidth={2.6} />
        <Text style={s.statLabel}>{label}</Text>
      </View>
      <Text style={[s.statValue, { color: valueColor }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, marginBottom: 12, ...shadow },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  title: { flex: 1, fontSize: 16, fontWeight: '900', color: colors.text },
  divider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 10 },
  statLabel: { fontSize: 13, color: colors.sub, fontWeight: '600', marginLeft: 4 },
  statValue: { fontSize: 17, fontWeight: '900', marginTop: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  track: { flex: 1, height: 12, borderRadius: 6, backgroundColor: '#F1ECE7', overflow: 'hidden', marginRight: 10 },
  fill: { height: 12, borderRadius: 6, backgroundColor: colors.primary },
  progressText: { fontSize: 12, color: colors.sub, fontWeight: '700' },
});
