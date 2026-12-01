import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Book,
  booksOverview,
  byRecent,
  listBooks,
  listPrivatePetties,
  listRecentEntries,
} from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { Card, Empty, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { EntryRow } from '../components/EntryRow';
import { PettyCard } from './PettyListScreen';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { startOfMonth } from '../utils/date';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function HomeScreen() {
  const nav = useNavigation<Nav>();
  const currency = useStore(s => s.currency);
  const monthStart = startOfMonth().toISOString();
  const books = useLiveQuery(() => listBooks());
  const petties = useLiveQuery(() => listPrivatePetties());
  const month = useLiveQuery(() => booksOverview(monthStart), [monthStart]);
  const recent = useLiveQuery(() => listRecentEntries(6));

  const spentPct =
    month && month.totalIn > 0
      ? Math.min(100, Math.round((month.totalOut / month.totalIn) * 100))
      : 0;
  const net = month ? month.totalIn - month.totalOut : 0;
  const now = new Date();

  return (
    <Screen>
      {/* Banner */}
      <View style={s.banner}>
        <View style={s.bannerText}>
          <Text style={s.bannerTitle}>Track your Expenses easily!</Text>
          <Text style={s.bannerSub}>
            Add cash in, cash out and see where your money goes.
          </Text>
          <Pressable
            onPress={() => nav.navigate('QuickEntry')}
            style={({ pressed }) => [s.bannerBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={s.bannerBtnText}>Add entry</Text>
            <Icon
              name="chevron-right"
              size={18}
              color={colors.text}
              strokeWidth={2.6}
            />
          </Pressable>
        </View>
        {/* Cropped copy of presenter.png so the chart card is not cut off. To undo: use presenter.png with the old bannerArt style. */}
        <View style={s.bannerArtBox}>
          <Image
            source={require('../assets/presenter-banner.png')}
            style={s.bannerArt}
            resizeMode="contain"
          />
        </View>
      </View>

      {/* Quick actions */}
      <View style={s.tiles}>
        <Tile
          label="Cash in"
          icon="arrow-down-left"
          color={colors.cashIn}
          bg={colors.cashInSoft}
          onPress={() => nav.navigate('QuickEntry', { type: 'in' })}
        />
        <Tile
          label="Cash out"
          icon="arrow-up-right"
          color={colors.primary}
          bg={colors.primarySoft}
          onPress={() => nav.navigate('QuickEntry', { type: 'out' })}
        />
        <Tile
          label="Books"
          icon="book-open"
          color={colors.purple}
          bg={colors.purpleSoft}
          onPress={() => nav.navigate('Books')}
        />
        <Tile
          label="Perse"
          icon="wallet"
          color={colors.warn}
          bg={colors.yellowSoft}
          onPress={() => nav.navigate('PettyList')}
        />
      </View>

      {/* This month */}
      <SectionTitle
        right={
          <View style={s.monthPill}>
            <Icon name="calendar" size={14} color={colors.sub} />
            <Text style={s.monthPillText}>
              {MONTHS[now.getMonth()].slice(0, 3)} {now.getFullYear()}
            </Text>
          </View>
        }
      >
        This month
      </SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row' }}>
          <MonthStat
            icon="arrow-up-right"
            iconColor={colors.primary}
            label="Cash out"
            value={formatMoney(month?.totalOut ?? 0, currency)}
          />
          <View style={s.divider} />
          <MonthStat
            icon="arrow-down-left"
            iconColor={colors.cashIn}
            label="Cash in"
            value={formatMoney(month?.totalIn ?? 0, currency)}
          />
          <View style={s.divider} />
          <MonthStat
            icon="wallet"
            iconColor={colors.blue}
            label="Net"
            value={formatMoney(net, currency)}
            valueColor={net < 0 ? colors.cashOut : colors.cashIn}
          />
        </View>
        <View style={s.progressRow}>
          <View style={s.track}>
            <View
              style={[
                s.fill,
                {
                  width: `${Math.max(
                    spentPct,
                    month && month.totalOut > 0 ? 3 : 0,
                  )}%`,
                },
              ]}
            />
          </View>
          <Text style={s.progressText}>
            {month && month.totalIn > 0
              ? `${spentPct}% of cash in`
              : 'All books'}
          </Text>
        </View>
      </Card>

      {/* Books: only the most recently used one (all of them are on the Books page) */}
      <SectionTitle>Books</SectionTitle>
      {books && books.length === 0 ? (
        <Card>
          <Empty
            icon="book-open"
            title="No books yet"
            text="A book is a separate group of cash in and cash out, for example a shop, a project or household. All books post to your bank account."
          />
        </Card>
      ) : null}
      {byRecent(books ?? [])
        .slice(0, 1)
        .map(b => (
          <BookCard
            key={b.id}
            b={b}
            currency={currency}
            onPress={() => nav.navigate('Book', { id: b.id })}
          />
        ))}

      {/* Perse: only the one money was last added to (all of them are on the Perse tab) */}
      <SectionTitle>Perse</SectionTitle>
      {petties && petties.length === 0 ? (
        <Pressable
          onPress={() => nav.navigate('PettyForm')}
          style={[s.addRow, shadow]}
        >
          <View style={[s.iconBox, { backgroundColor: colors.yellowSoft }]}>
            <Icon name="wallet" size={20} color={colors.warn} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.bookName}>Add a Perse</Text>
            <Text style={s.sub}>Independent, not attached to any book</Text>
          </View>
          <Icon name="plus" size={20} color={colors.warn} />
        </Pressable>
      ) : null}
      {byRecent(petties ?? [])
        .slice(0, 1)
        .map(p => (
          <PettyCard
            key={p.id}
            p={p}
            currency={currency}
            onPress={() => nav.navigate('Petty', { id: p.id })}
          />
        ))}

      {/* Recent */}
      {recent && recent.length > 0 ? (
        <>
          <SectionTitle>Recent transactions</SectionTitle>
          <View style={s.recent}>
            {recent.map(e => (
              <EntryRow
                key={e.id}
                e={e}
                currency={currency}
                context={e.ledgerName}
                onPress={() => nav.navigate('Entry', { id: e.id })}
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function Tile({
  label,
  icon,
  color,
  bg,
  onPress,
}: {
  label: string;
  icon: string;
  color: string;
  bg: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        s.tile,
        { backgroundColor: bg },
        pressed && { opacity: 0.8 },
      ]}
    >
      <View style={[s.tileIcon, { backgroundColor: color }]}>
        <Icon name={icon} size={20} color="#FFFFFF" strokeWidth={2.6} />
      </View>
      <Text style={s.tileText} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

function MonthStat({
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
      <Text
        style={[s.statValue, { color: valueColor }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

export function BookCard({
  b,
  currency,
  onPress,
}: {
  b: Book;
  currency: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.book, pressed && { opacity: 0.85 }]}
    >
      <View style={s.bookTop}>
        <View style={s.iconBox}>
          <Icon name="book-open" size={20} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.bookName} numberOfLines={1}>
            {b.name}
          </Text>
          <Text style={s.sub}>
            {b.count} entr{b.count === 1 ? 'y' : 'ies'} · Perse{' '}
            {formatMoney(b.pettyBalance, currency)}
          </Text>
        </View>
        <Icon name="chevron-right" size={20} color={colors.faint} />
      </View>
      <View style={s.bookStats}>
        <BookStat
          label="Cash in"
          value={formatMoney(b.totalIn, currency)}
          color={colors.cashIn}
        />
        <BookStat
          label="Cash out"
          value={formatMoney(b.totalOut, currency)}
          color={colors.cashOut}
        />
        <BookStat
          label="Balance"
          value={formatMoney(b.balance, currency)}
          color={b.balance < 0 ? colors.cashOut : colors.text}
        />
      </View>
    </Pressable>
  );
}

function BookStat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.bookStatLabel}>{label}</Text>
      <Text
        style={[s.bookStatValue, { color }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    backgroundColor: colors.cream,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: 14,
    minHeight: 168,
    ...shadow,
  },
  bannerText: {
    flex: 1.25,
    padding: 18,
    paddingRight: 4,
    justifyContent: 'center',
    zIndex: 1,
  },
  bannerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.text,
    lineHeight: 27,
  },
  bannerSub: { fontSize: 13, color: '#4B5563', marginTop: 6, lineHeight: 18 },
  bannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.yellow,
    // old: borderRadius: radius.pill. A radius far bigger than the button draws square on some Android phones;
    // about half the button height (~40) keeps it a pill everywhere.
    borderRadius: 20,
    overflow: 'hidden',
    paddingVertical: 9,
    paddingLeft: 16,
    paddingRight: 10,
    marginTop: 12,
  },
  bannerBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    marginRight: 4,
  },
  // old: bannerArt: { flex: 1, height: '100%', minHeight: 168, marginLeft: -24 },
  bannerArtBox: { flex: 1, marginLeft: -8 },
  bannerArt: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    width: undefined,
    height: undefined,
    aspectRatio: 570 / 445,
  },
  tiles: { flexDirection: 'row', marginBottom: 14, marginHorizontal: -3 },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 2,
    marginHorizontal: 3,
    borderRadius: radius.md,
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  tileText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  monthPill: { flexDirection: 'row', alignItems: 'center' },
  monthPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.sub,
    marginLeft: 5,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: 10,
  },
  statLabel: {
    fontSize: 13,
    color: colors.sub,
    fontWeight: '600',
    marginLeft: 4,
  },
  statValue: { fontSize: 17, fontWeight: '900', marginTop: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  track: {
    flex: 1,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#F1ECE7',
    overflow: 'hidden',
    marginRight: 10,
  },
  fill: { height: 12, borderRadius: 6, backgroundColor: colors.primary },
  progressText: { fontSize: 12, color: colors.sub, fontWeight: '700' },
  book: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    ...shadow,
  },
  bookTop: { flexDirection: 'row', alignItems: 'center' },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  bookName: { fontSize: 16, fontWeight: '800', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  bookStats: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  bookStatLabel: { fontSize: 11, color: colors.sub, fontWeight: '600' },
  bookStatValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
    paddingRight: 6,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
  },
  recent: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    overflow: 'hidden',
    ...shadow,
  },
});
