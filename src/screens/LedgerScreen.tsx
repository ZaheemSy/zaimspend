import React, { useLayoutEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  categoryBreakdown,
  Entry,
  EntryType,
  getLedgerInfo,
  getLedgerSummary,
  LedgerRef,
  listBooks,
  listEntries,
} from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { Button, Chip, Empty, Loading, SectionTitle } from '../components/ui';
import { EntryRow } from '../components/EntryRow';
import { Breakdown } from '../components/Breakdown';
import { Icon } from '../components/Icon';
import { BookHero } from '../components/BookHero';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { dayKey, formatDayHeader } from '../utils/date';
import type { RootScreenProps, RootStackParamList } from '../navigation/types';
import { PurseView } from './PurseScreen';
import { ymLabel, ymRange } from '../utils/month';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type View_ = 'entries' | 'categories';
type Filter = 'all' | EntryType;

/** A book. (A Perse has its own page, PurseView in PurseScreen.tsx: Spend and Money added tabs.) */
export function LedgerView({
  ledger,
  month,
  onClearMonth,
}: {
  ledger: LedgerRef;
  /** 'YYYY-MM': only that month's entries and totals. */
  month?: string;
  onClearMonth?: () => void;
}) {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const currency = useStore(s => s.currency);
  const [view, setView] = useState<View_>('entries');
  const [filter, setFilter] = useState<Filter>('all');
  const key = [ledger.kind, ledger.id, month];
  const range = month ? ymRange(month) : null;

  const info = useLiveQuery(() => getLedgerInfo(ledger), key);
  const summary = useLiveQuery(() => getLedgerSummary(ledger), key);
  const entries = useLiveQuery(
    () =>
      listEntries(ledger, {
        type: filter === 'all' ? undefined : filter,
        limit: 500,
        from: range?.from,
        to: range?.to,
      }),
    [...key, filter],
  );
  const inRows = useLiveQuery(
    () => categoryBreakdown(ledger, 'in', range?.from, range?.to),
    key,
  );
  const outRows = useLiveQuery(
    () => categoryBreakdown(ledger, 'out', range?.from, range?.to),
    key,
  );
  // A month: its own cash in / cash out
  const monthTotals = useLiveQuery(async () => {
    if (!range) return null;
    const all = await listEntries(ledger, { from: range.from, to: range.to });
    const totalIn = all
      .filter(e => e.type === 'in')
      .reduce((a, e) => a + e.amount, 0);
    const totalOut = all
      .filter(e => e.type === 'out')
      .reduce((a, e) => a + e.amount, 0);
    return { totalIn, totalOut };
  }, key);
  const bookPetty = useLiveQuery(async () => {
    if (ledger.kind !== 'book') return null;
    const b = (await listBooks()).find(x => x.id === ledger.id);
    return b ? { id: b.pettyId, balance: b.pettyBalance } : null;
  }, key);

  if (!summary || info === undefined) return <Loading />;
  if (info === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Empty icon="info" title="This was deleted" />
      </View>
    );
  }

  const isPetty = ledger.kind === 'petty';
  const openEntry = (e: Entry) => nav.navigate('Entry', { id: e.id });
  const add = (type: EntryType) =>
    nav.navigate('Entry', { kind: ledger.kind, ledgerId: ledger.id, type });

  // Group entries by day
  const groups: { key: string; title: string; net: number; items: Entry[] }[] =
    [];
  for (const e of entries ?? []) {
    const k = dayKey(e.at);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) {
      g = { key: k, title: formatDayHeader(e.at), net: 0, items: [] };
      groups.push(g);
    }
    g.net += e.type === 'in' ? e.amount : -e.amount;
    g.items.push(e);
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
        {month ? (
          <View style={s.monthRow}>
            <View style={s.monthPill}>
              <Icon name="calendar" size={15} color={colors.primary} />
              <Text style={s.monthPillText}>{ymLabel(month)}</Text>
              {onClearMonth ? (
                <Pressable
                  onPress={onClearMonth}
                  hitSlop={10}
                  accessibilityLabel="Show all months"
                >
                  <Icon name="x" size={16} color={colors.primary} />
                </Pressable>
              ) : null}
            </View>
            <Text style={s.monthHint}>Only this month</Text>
          </View>
        ) : null}
        {isPetty ? (
          <View style={[s.hero, { backgroundColor: colors.warn }]}>
            <View style={s.ring} />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Icon
                name={isPetty ? 'wallet' : 'book-open'}
                size={16}
                color="#FFFFFFCC"
              />
              <Text style={s.heroLabel}>
                {month
                  ? `${ymLabel(month)}  ·  Net`
                  : isPetty
                  ? info.bookName
                    ? `Wallet of ${info.bookName}`
                    : `${info.name}  ·  independent`
                  : 'Book balance'}
              </Text>
            </View>
            <Text style={s.heroAmount}>
              {formatMoney(
                monthTotals
                  ? monthTotals.totalIn - monthTotals.totalOut
                  : summary.balance,
                currency,
              )}
            </Text>
            <View style={s.heroStats}>
              <View style={{ flex: 1 }}>
                <Text style={s.statLabel}>
                  {month ? 'Cash in this month' : 'Total cash in'}
                </Text>
                <Text style={s.statValue}>
                  {formatMoney(
                    monthTotals?.totalIn ?? summary.totalIn,
                    currency,
                  )}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.statLabel}>
                  {month ? 'Cash out this month' : 'Total cash out'}
                </Text>
                <Text style={s.statValue}>
                  {formatMoney(
                    monthTotals?.totalOut ?? summary.totalOut,
                    currency,
                  )}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <BookHero
            label={month ? `${ymLabel(month)}  ·  Net` : 'Book balance'}
            balance={formatMoney(
              monthTotals
                ? monthTotals.totalIn - monthTotals.totalOut
                : summary.balance,
              currency,
            )}
            inLabel={month ? 'Cash in this month' : 'Total cash in'}
            inValue={formatMoney(
              monthTotals?.totalIn ?? summary.totalIn,
              currency,
            )}
            outLabel={month ? 'Cash out this month' : 'Total cash out'}
            outValue={formatMoney(
              monthTotals?.totalOut ?? summary.totalOut,
              currency,
            )}
          />
        )}

        {bookPetty ? (
          <Pressable
            onPress={() => nav.navigate('Petty', { id: bookPetty.id })}
            style={s.pettyCard}
          >
            <View style={s.pettyIcon}>
              <Icon name="wallet" size={20} color={colors.warn} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.pettyTitle}>Wallet</Text>
              <Text style={s.pettySub}>
                Money set aside, and how it is spent
              </Text>
            </View>
            <Text style={s.pettyAmount}>
              {formatMoney(bookPetty.balance, currency)}
            </Text>
            <Icon name="chevron-right" size={20} color={colors.faint} />
          </Pressable>
        ) : null}

        <View style={s.tabs}>
          {(
            [
              { k: 'entries', label: 'Entries', icon: 'layers' },
              { k: 'categories', label: 'By category', icon: 'chart-pie' },
            ] as const
          ).map(t => (
            <Pressable
              key={t.k}
              onPress={() => setView(t.k)}
              style={[s.tab, view === t.k && s.tabOn]}
            >
              <Icon
                name={t.icon}
                size={16}
                color={view === t.k ? colors.primary : colors.sub}
              />
              <Text style={[s.tabText, view === t.k && { color: colors.text }]}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {view === 'entries' ? (
          <>
            <View style={{ flexDirection: 'row', marginTop: 4 }}>
              <Chip
                label="All"
                selected={filter === 'all'}
                onPress={() => setFilter('all')}
              />
              <Chip
                label="Cash in"
                icon="arrow-down-left"
                color={colors.cashIn}
                selected={filter === 'in'}
                onPress={() => setFilter('in')}
              />
              <Chip
                label="Cash out"
                icon="arrow-up-right"
                color={colors.cashOut}
                selected={filter === 'out'}
                onPress={() => setFilter('out')}
              />
            </View>
            {entries && entries.length === 0 ? (
              <Empty
                icon={isPetty ? 'wallet' : 'book-open'}
                title="No entries yet"
                text={
                  isPetty
                    ? 'Add cash in to fund this wallet. You will be asked if it comes from the main account.'
                    : 'Use Cash in and Cash out below. Every entry updates your bank account.'
                }
              />
            ) : null}
            {groups.map(g => (
              <View key={g.key}>
                <SectionTitle
                  right={
                    <Text
                      style={[
                        s.dayTotal,
                        { color: g.net < 0 ? colors.cashOut : colors.cashIn },
                      ]}
                    >
                      {g.net < 0 ? '-' : '+'}
                      {formatMoney(Math.abs(g.net), currency)}
                    </Text>
                  }
                >
                  {g.title}
                </SectionTitle>
                <View style={s.list}>
                  {g.items.map(e => (
                    <EntryRow
                      key={e.id}
                      e={e}
                      currency={currency}
                      onPress={() => openEntry(e)}
                    />
                  ))}
                </View>
              </View>
            ))}
          </>
        ) : (
          <>
            <Breakdown
              ledger={ledger}
              type="in"
              rows={inRows}
              currency={currency}
              onOpenEntry={openEntry}
            />
            <Breakdown
              ledger={ledger}
              type="out"
              rows={outRows}
              currency={currency}
              onOpenEntry={openEntry}
            />
          </>
        )}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
        <Button
          title="Cash in"
          icon="plus"
          color={colors.cashIn}
          onPress={() => add('in')}
          style={{ flex: 1, marginRight: 8 }}
        />
        <Button
          title="Cash out"
          icon="minus"
          color={colors.cashOut}
          onPress={() => add('out')}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

export function BookScreen({ route, navigation }: RootScreenProps<'Book'>) {
  const { id, month } = route.params;
  const info = useLiveQuery(() => getLedgerInfo({ kind: 'book', id }), [id]);
  useLayoutEffect(() => {
    navigation.setOptions({
      title: info?.name ?? 'Book',
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable
            onPress={() =>
              navigation.navigate('Report', { ledger: { kind: 'book', id } })
            }
            hitSlop={10}
            accessibilityLabel="Export report"
            style={{ marginRight: 20 }}
          >
            <Icon name="file-down" size={21} color={colors.primary} />
          </Pressable>
          <Pressable
            onPress={() => navigation.navigate('BookForm', { id })}
            hitSlop={10}
            accessibilityLabel="Edit book"
          >
            <Icon name="pencil" size={20} color={colors.primary} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, info?.name, id]);
  return (
    <LedgerView
      ledger={{ kind: 'book', id }}
      month={month}
      onClearMonth={() => navigation.setParams({ month: undefined })}
    />
  );
}

export function PettyScreen({ route, navigation }: RootScreenProps<'Petty'>) {
  const { id } = route.params;
  const info = useLiveQuery(() => getLedgerInfo({ kind: 'petty', id }), [id]);
  const independent = !!info && !info.bookId;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: info?.name ?? 'Wallet',
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable
            onPress={() =>
              navigation.navigate('Report', { ledger: { kind: 'petty', id } })
            }
            hitSlop={10}
            accessibilityLabel="Export report"
            style={independent ? { marginRight: 20 } : undefined}
          >
            <Icon name="file-down" size={21} color={colors.primary} />
          </Pressable>
          {independent ? (
            <Pressable
              onPress={() => navigation.navigate('PettyForm', { id })}
              hitSlop={10}
              accessibilityLabel="Edit wallet"
            >
              <Icon name="pencil" size={20} color={colors.primary} />
            </Pressable>
          ) : null}
        </View>
      ),
    });
  }, [navigation, info?.name, independent, id]);
  return <PurseView pettyId={id} />;
}

const s = StyleSheet.create({
  monthRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  monthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  monthPillText: {
    color: colors.primary,
    fontWeight: '800',
    fontSize: 14,
    marginHorizontal: 6,
  },
  monthHint: { marginLeft: 10, fontSize: 13, color: colors.sub },
  hero: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: 20,
    marginBottom: 12,
    overflow: 'hidden',
    ...shadow,
  },
  ring: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 24,
    borderColor: 'rgba(255,255,255,0.12)',
    right: -40,
    top: -50,
  },
  heroLabel: {
    color: '#FFFFFFCC',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 6,
  },
  heroAmount: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
    marginTop: 4,
  },
  heroStats: { flexDirection: 'row', marginTop: 14 },
  statLabel: { color: '#FFFFFFBB', fontSize: 12 },
  statValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 2,
  },
  pettyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 12,
    ...shadow,
  },
  pettyIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.yellowSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  pettyTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  pettySub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  pettyAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.warn,
    marginRight: 4,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#F4ECE4',
    borderRadius: radius.pill,
    padding: 4,
    marginBottom: 8,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  tabOn: { backgroundColor: colors.card, ...shadow },
  tabText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.sub,
    marginLeft: 6,
  },
  list: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.card,
    ...shadow,
  },
  dayTotal: { fontSize: 13, fontWeight: '700' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    padding: 12,
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...shadow,
    elevation: 10,
  },
});
