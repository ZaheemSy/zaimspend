import React, { useLayoutEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { ChartEntry, EntryType, listChartEntries } from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { ChartPath, filterPath, GroupBy, groupSlices, NONE, Slice, total } from '../charts/group';
import { Chip, Empty, Loading, Screen } from '../components/ui';
import { Donut } from '../components/Donut';
import { EntryRow } from '../components/EntryRow';
import { Icon } from '../components/Icon';
import { SlidingTabs } from '../components/SlidingTabs';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { Period, PERIODS, periodLabel, periodRange } from '../utils/period';
import type { RootScreenProps } from '../navigation/types';

/**
 * Charts, one level per screen (Back goes up a level):
 *  1. categories;
 *  2. one category: its sub-categories, plus the firms and people of its entries that have no sub-category;
 *  3. one sub-category: its firms and people;
 *  4. one firm or person there: the entries.
 * Firms and people are two separate lists (an entry can have both), each adding up to the full amount.
 * Money is counted once: see listChartEntries.
 */
export function ChartsScreen({ route, navigation }: RootScreenProps<'Charts'>) {
  const p = route.params ?? {};
  const type: EntryType = p.type ?? 'out';
  const period: Period = p.period ?? 'month';
  const path: ChartPath = { categoryId: p.categoryId, subcategoryId: p.subcategoryId, firmId: p.firmId, personId: p.personId };
  const currency = useStore(s => s.currency);
  const categories = useStore(s => s.categories);
  const subs = useStore(s => s.subcategories);
  const all = useLiveQuery(() => listChartEntries(type, periodRange(period)), [type, period]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Charts' });
  }, [navigation]);

  if (!all) return <Loading />;
  const rows = filterPath(all, path);
  const sum = total(rows);
  const level = p.firmId || p.personId ? 4 : p.subcategoryId ? 3 : p.categoryId ? 2 : 1;

  // Breadcrumb names
  const catName =
    p.categoryId === NONE ? 'No category' : categories.find(c => c.id === p.categoryId)?.name ?? '';
  const subName =
    p.subcategoryId === NONE ? 'No sub-category' : subs.find(x => x.id === p.subcategoryId)?.name ?? '';
  const leafName = p.firmId
    ? p.firmId === NONE
      ? 'No firm'
      : rows[0]?.firmName ?? ''
    : p.personId
    ? p.personId === NONE
      ? 'No person'
      : rows[0]?.personName ?? ''
    : '';
  const crumbs = ['All', level >= 2 ? catName : null, p.subcategoryId ? subName : null, level === 4 ? leafName : null].filter(
    (x): x is string => x !== null,
  );

  const go = (more: Partial<NonNullable<typeof route.params>>) => navigation.push('Charts', { ...p, type, period, ...more });

  // What the donut shows at this level
  let donutBy: GroupBy = level === 1 ? 'category' : level === 2 ? 'subcategory' : 'firm';
  let donut = level === 4 ? [] : groupSlices(rows, donutBy);
  // A category without any sub-category: show it by firm straight away.
  if (level === 2 && donut.length > 0 && donut.every(s => s.key === NONE)) {
    donutBy = 'firm';
    donut = groupSlices(rows, 'firm');
  }

  const noSub = level === 2 ? filterPath(rows, { subcategoryId: NONE }) : [];

  return (
    <Screen>
      {level === 1 ? (
        <>
          <SlidingTabs
            tabs={[
              { k: 'out', label: 'Cash out', icon: 'arrow-up-right', color: colors.cashOut },
              { k: 'in', label: 'Cash in', icon: 'arrow-down-left', color: colors.cashIn },
            ]}
            value={type}
            onChange={t => navigation.setParams({ type: t })}
            style={{ marginBottom: 10 }}
            textStyle={{ fontSize: 14, fontWeight: '800' }}
            iconSize={16}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 8 }}>
            {PERIODS.map(x => (
              <Chip key={x.k} label={x.label} selected={period === x.k} onPress={() => navigation.setParams({ period: x.k })} />
            ))}
          </ScrollView>
        </>
      ) : (
        <View style={s.crumbs}>
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <React.Fragment key={i}>
                <Pressable disabled={last} onPress={() => navigation.pop(crumbs.length - 1 - i)} hitSlop={6}>
                  <Text style={[s.crumb, last && s.crumbLast]} numberOfLines={1}>
                    {c}
                  </Text>
                </Pressable>
                {!last ? <Icon name="chevron-right" size={14} color={colors.faint} /> : null}
              </React.Fragment>
            );
          })}
          <Text style={s.crumbInfo}>
            {'  ·  '}
            {periodLabel(period)} · {type === 'out' ? 'Cash out' : 'Cash in'}
          </Text>
        </View>
      )}

      {rows.length === 0 ? (
        <View style={s.card}>
          <Empty icon="chart-pie" title="Nothing here" text={`No ${type === 'out' ? 'spending' : 'cash in'} in ${periodLabel(period).toLowerCase()}.`} />
        </View>
      ) : level === 4 ? (
        <>
          <View style={[s.card, { alignItems: 'center' }]}>
            <Text style={s.totalLabel}>{leafName}</Text>
            <Text style={[s.totalBig, { color: type === 'out' ? colors.cashOut : colors.cashIn }]}>{formatMoney(sum, currency)}</Text>
            <Text style={s.totalLabel}>
              {rows.length} entr{rows.length === 1 ? 'y' : 'ies'}
            </Text>
          </View>
          <View style={[s.list, { marginTop: 14 }]}>
            {rows.map(e => (
              <EntryRow key={e.id} e={e} currency={currency} context={e.ledgerName} onPress={() => navigation.navigate('Entry', { id: e.id })} />
            ))}
          </View>
        </>
      ) : (
        <>
          <View style={[s.card, { alignItems: 'center' }]}>
            <Donut
              slices={donut}
              centerTop={level === 1 ? (type === 'out' ? 'Spent' : 'Cash in') : crumbs[crumbs.length - 1]}
              centerBig={formatMoney(sum, currency)}
            />
            <Text style={s.donutBy}>
              by {donutBy === 'category' ? 'category' : donutBy === 'subcategory' ? 'sub-category' : 'firm'}
            </Text>
          </View>

          {level === 1 ? (
            <Section title="Categories">
              {donut.map(sl => (
                <Row key={sl.key} sl={sl} sum={sum} currency={currency} onPress={() => go({ categoryId: sl.key })} />
              ))}
            </Section>
          ) : null}

          {level === 2 && donutBy === 'subcategory' ? (
            <>
              <Section title="Sub-categories">
                {donut.map(sl => (
                  <Row key={sl.key} sl={sl} sum={sum} currency={currency} onPress={() => go({ subcategoryId: sl.key })} />
                ))}
              </Section>
              {noSub.length ? (
                <>
                  <Parties title="No sub-category · firms" by="firm" rows={noSub} sum={sum} currency={currency} onOpen={k => go({ subcategoryId: NONE, firmId: k })} />
                  <Parties title="No sub-category · people" by="person" rows={noSub} sum={sum} currency={currency} onOpen={k => go({ subcategoryId: NONE, personId: k })} />
                </>
              ) : null}
            </>
          ) : null}

          {level === 3 || (level === 2 && donutBy === 'firm') ? (
            <>
              <Parties title="Firms" by="firm" rows={rows} sum={sum} currency={currency} onOpen={k => go({ firmId: k })} />
              <Parties title="People" by="person" rows={rows} sum={sum} currency={currency} onOpen={k => go({ personId: k })} />
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={s.section}>{title}</Text>
      {note ? <Text style={s.note}>{note}</Text> : null}
      <View style={s.list}>{children}</View>
    </View>
  );
}

/** Firms or people of these entries (each list adds up to the whole amount, with "No firm" / "No person"). */
function Parties({
  title,
  by,
  rows,
  sum,
  currency,
  onOpen,
}: {
  title: string;
  by: 'firm' | 'person';
  rows: ChartEntry[];
  sum: number;
  currency: string;
  onOpen: (key: string) => void;
}) {
  const slices = groupSlices(rows, by);
  if (!slices.length) return null;
  return (
    <Section title={title}>
      {slices.map(sl => (
        <Row key={sl.key} sl={sl} sum={sum} currency={currency} avatar onPress={() => onOpen(sl.key)} />
      ))}
    </Section>
  );
}

function Row({
  sl,
  sum,
  currency,
  onPress,
  avatar,
}: {
  sl: Slice;
  sum: number;
  currency: string;
  onPress?: () => void;
  avatar?: boolean;
}) {
  const pct = sum > 0 ? Math.round((sl.amount / sum) * 100) : 0;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
      <View style={[s.icon, { backgroundColor: sl.color + '22' }]}>
        {avatar ? (
          <Text style={[s.initial, { color: sl.key === NONE ? colors.sub : sl.color }]}>{sl.key === NONE ? '–' : sl.name.charAt(0).toUpperCase()}</Text>
        ) : (
          <Icon name={sl.icon ?? 'tag'} size={18} color={sl.color} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.name, sl.key === NONE && { color: colors.sub }]} numberOfLines={1}>
          {sl.name}
        </Text>
        <View style={s.barBg}>
          <View style={[s.bar, { width: `${Math.max(2, pct)}%`, backgroundColor: sl.color }]} />
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
        <Text style={s.amount}>{formatMoney(sl.amount, currency)}</Text>
        <Text style={s.pct}>
          {pct}% · {sl.count}
        </Text>
      </View>
      {onPress ? <Icon name="chevron-right" size={18} color={colors.faint} /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 },
  crumb: { fontSize: 14, fontWeight: '700', color: colors.primary, marginHorizontal: 2 },
  crumbLast: { color: colors.text, fontWeight: '900' },
  crumbInfo: { fontSize: 12, color: colors.sub, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, ...shadow },
  donutBy: { fontSize: 12, color: colors.sub, marginTop: 8, fontWeight: '600' },
  totalLabel: { fontSize: 13, color: colors.sub, fontWeight: '700' },
  totalBig: { fontSize: 28, fontWeight: '900', marginVertical: 4 },
  section: { fontSize: 16, fontWeight: '900', color: colors.text, marginBottom: 8, marginLeft: 2 },
  note: { fontSize: 12, color: colors.sub, marginBottom: 6, marginLeft: 2 },
  list: { backgroundColor: colors.card, borderRadius: radius.lg, overflow: 'hidden', ...shadow },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  initial: { fontSize: 16, fontWeight: '900' },
  name: { fontSize: 15, fontWeight: '700', color: colors.text },
  barBg: { height: 5, borderRadius: 3, backgroundColor: colors.bg, marginTop: 6, overflow: 'hidden' },
  bar: { height: 5, borderRadius: 3 },
  amount: { fontSize: 14, fontWeight: '800', color: colors.text },
  pct: { fontSize: 11, color: colors.sub, marginTop: 2 },
});
