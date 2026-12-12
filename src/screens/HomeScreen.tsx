import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Book,
  booksOverview,
  EntryType,
  byRecent,
  getBank,
  listBooks,
  listPrivatePetties,
  listRecentEntries,
} from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { dayStr, listReminders } from '../db/reminders';
import { Card, Empty, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { EntryRow } from '../components/EntryRow';
import { PettyCard } from './PettyListScreen';
import { BookCashModal } from '../components/BookCashModal';
import { MonthCard } from '../components/MonthCard';
import { NewBookModal } from '../components/NewBookModal';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { startOfMonth } from '../utils/date';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const HOME_ART = require('../assets/home-hero.png');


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
  const bank = useLiveQuery(() => getBank());
  const reminders = useLiveQuery(() => listReminders());
  const todayStr = dayStr(new Date());
  const dueReminders = (reminders ?? []).filter(r => !r.doneAt && r.dueDay <= todayStr).length;
  // Cash in all wallets: independent ones + each book's own wallet.
  const walletTotal =
    (petties ?? []).reduce((t, p) => t + p.balance, 0) + (books ?? []).reduce((t, b) => t + b.pettyBalance, 0);
  const [cash, setCash] = useState<EntryType | null>(null);
  // "Create book" from the no-books pop-up: which pop-up (Cash in / Cash out) to go back to after
  const [newBook, setNewBook] = useState<EntryType | null>(null);

  const now = new Date();

  return (
    <Screen>
      {/* Banner */}
      <View style={s.banner}>
        <View style={s.bannerText}>
          <Pressable onPress={() => nav.navigate('Tabs', { screen: 'Bank' })} hitSlop={6}>
            <Text style={s.bannerLabel} numberOfLines={1}>
              {bank?.name ?? 'Bank balance'}
            </Text>
            <Text
              style={[s.bannerAmount, (bank?.balance ?? 0) < 0 && { color: colors.cashOut }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatMoney(bank?.balance ?? 0, currency)}
            </Text>
          </Pressable>
          <Pressable onPress={() => nav.navigate('PettyList')} hitSlop={6} style={s.bannerWallet}>
            <Icon name="wallet" size={14} color="#4B5563" />
            <Text style={s.bannerSub} numberOfLines={1} adjustsFontSizeToFit>
              {'  '}Wallets {formatMoney(walletTotal, currency)}
            </Text>
          </Pressable>
          <View style={s.bannerBtns}>
            <Pressable
              onPress={() => nav.navigate('Logs', { kanks: false })}
              style={({ pressed }) => [s.bannerBtn, pressed && { opacity: 0.85 }]}
            >
              <Icon name="history" size={17} color={colors.text} strokeWidth={2.6} />
              <Text style={[s.bannerBtnText, { marginLeft: 6 }]}>Logs</Text>
              <Icon
                name="chevron-right"
                size={18}
                color={colors.text}
                strokeWidth={2.6}
              />
            </Pressable>
            <Pressable
              onPress={() => nav.navigate('Charts')}
              accessibilityLabel="Charts"
              hitSlop={6}
              style={({ pressed }) => [s.bannerBtn, s.bannerIconBtn, pressed && { opacity: 0.85 }]}
            >
              <Icon name="chart-pie" size={19} color={colors.text} strokeWidth={2.6} />
            </Pressable>
          </View>
        </View>
        {/* Boy holding a chart card (cropped from "Smiling Boy Holding Rising Bar Chart"), pinned bottom right. */}
        <Image source={HOME_ART} style={s.bannerArt} resizeMode="contain" />
      </View>

      {/* Quick actions */}
      <View style={s.tiles}>
        <Tile
          label="Cash in"
          icon="arrow-down-left"
          color={colors.cashIn}
          bg={colors.cashInSoft}
          onPress={() => setCash('in')}
        />
        <Tile
          label="Cash out"
          icon="arrow-up-right"
          color={colors.primary}
          bg={colors.primarySoft}
          onPress={() => setCash('out')}
        />
        <Tile
          label="Books"
          icon="book-open"
          color={colors.purple}
          bg={colors.purpleSoft}
          onPress={() => nav.navigate('Books')}
        />
        <Tile
          label="Wallet"
          icon="wallet"
          color={colors.warn}
          bg={colors.yellowSoft}
          onPress={() => nav.navigate('PettyList')}
        />
      </View>
      <View style={s.tiles}>
        <Tile
          label="Reminders"
          icon="bell"
          color={colors.blue}
          bg={colors.blueSoft}
          badge={dueReminders}
          onPress={() => nav.navigate('Reminders')}
        />
        <Tile
          label="Dues"
          icon="hand-coins"
          color={colors.cashIn}
          bg={colors.cashInSoft}
          onPress={() => nav.navigate('Kanks')}
        />
        <Tile label="Go Dutch" icon="split" color={colors.pink} bg={colors.pinkSoft} onPress={() => nav.navigate('GoDutch')} />
        {/* Place for a feature still to come. */}
        <Tile label="Dummy" icon="sparkles" color={colors.bank} bg={colors.bankSoft} onPress={() => {}} />
      </View>

      {/* This month */}
      <SectionTitle
        right={
          <Pressable
            onPress={() => nav.navigate('Months')}
            hitSlop={6}
            accessibilityLabel="Other months"
            style={({ pressed }) => [s.monthPill, pressed && { opacity: 0.75 }]}>
            <Icon name="calendar" size={14} color={colors.primary} />
            <Text style={s.monthPillText}>
              {MONTHS[now.getMonth()].slice(0, 3)} {now.getFullYear()}
            </Text>
            <Icon name="chevron-down" size={14} color={colors.primary} />
          </Pressable>
        }
      >
        This month
      </SectionTitle>
      <MonthCard totalIn={month?.totalIn ?? 0} totalOut={month?.totalOut ?? 0} currency={currency} />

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
      <SectionTitle>Wallet</SectionTitle>
      {petties && petties.length === 0 ? (
        <Pressable
          onPress={() => nav.navigate('PettyForm')}
          style={[s.addRow, shadow]}
        >
          <View style={[s.iconBox, { backgroundColor: colors.yellowSoft }]}>
            <Icon name="wallet" size={20} color={colors.warn} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.bookName}>Add a wallet</Text>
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
      <BookCashModal type={cash} onClose={() => setCash(null)} onCreateBook={() => setNewBook(cash ?? 'out')} />
      <NewBookModal
        visible={!!newBook}
        onClose={() => setNewBook(null)}
        onCreated={() => setCash(newBook)} // back to the Cash in / Cash out pop-up it came from
      />
    </Screen>
  );
}

function Tile({
  label,
  icon,
  color,
  bg,
  badge,
  onPress,
}: {
  label: string;
  icon: string;
  color: string;
  bg: string;
  /** Red count on the icon (e.g. reminders late or due today). */
  badge?: number;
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
        {badge ? (
          <View style={s.tileBadge}>
            <Text style={s.tileBadgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text style={s.tileText} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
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
            {b.count} entr{b.count === 1 ? 'y' : 'ies'} · Wallet{' '}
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
    backgroundColor: '#FEF3CB', // same cream as the picture
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: 14,
    minHeight: 168,
    ...shadow,
  },
  bannerText: {
    width: '64%',
    padding: 18,
    paddingRight: 4,
    justifyContent: 'center',
    zIndex: 1,
  },
  bannerLabel: { fontSize: 13, color: '#4B5563', fontWeight: '700' },
  bannerAmount: { fontSize: 26, fontWeight: '900', color: colors.text, marginTop: 2 },
  bannerWallet: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  bannerSub: { flexShrink: 1, fontSize: 14, color: '#4B5563', fontWeight: '700' },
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
  bannerIconBtn: { marginLeft: 8, paddingLeft: 11, paddingRight: 11 },
  bannerBtns: { flexDirection: 'row', alignItems: 'center' },
  bannerBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    marginRight: 4,
  },
  bannerArt: { position: 'absolute', right: 0, bottom: 0, width: '36%', height: undefined, aspectRatio: 760 / 547 },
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
  tileBadge: {
    position: 'absolute',
    top: -5,
    right: -8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  tileText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  monthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  monthPillText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
    marginHorizontal: 5,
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
