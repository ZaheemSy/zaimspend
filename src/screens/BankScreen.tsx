import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BankActivity, getBank, listBankActivity, listBooks, listPrivatePetties } from '../db/repo';
import { useLiveQuery, useStore } from '../store/useStore';
import { BankCard } from '../components/BankCard';
import { Empty, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { dayKey, formatDayHeader, formatTime } from '../utils/date';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';

type Tab = 'books' | 'wallets';

/**
 * Bank tab. Books: the bank is the total of all books (cash in minus cash out), with each book's part and
 * every book entry. Wallets: the independent wallets (not part of the bank): added, spent and left.
 */
export function BankScreen() {
  const [tab, setTab] = useState<Tab>('books');
  return (
    <Screen>
      <View style={s.tabs}>
        {(
          [
            { k: 'books', label: 'Books', icon: 'book-open' },
            { k: 'wallets', label: 'Wallets', icon: 'wallet' },
          ] as const
        ).map(t => (
          <Pressable key={t.k} onPress={() => setTab(t.k)} style={[s.tab, tab === t.k && s.tabOn]}>
            <Icon name={t.icon} size={15} color={tab === t.k ? colors.bank : colors.sub} />
            <Text style={[s.tabText, tab === t.k && { color: colors.text }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'books' ? <BooksPart /> : <WalletsPart />}
    </Screen>
  );
}

function BooksPart() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currency = useStore(s => s.currency);
  const bank = useLiveQuery(() => getBank());
  const books = useLiveQuery(() => listBooks());
  const activity = useLiveQuery(() => listBankActivity());

  const groups: { key: string; title: string; items: BankActivity[] }[] = [];
  for (const a of activity ?? []) {
    const k = dayKey(a.at);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) {
      g = { key: k, title: formatDayHeader(a.at), items: [] };
      groups.push(g);
    }
    g.items.push(a);
  }

  return (
    <>
      {bank ? <BankCard bank={bank} currency={currency} /> : null}

      {books && books.length > 0 ? (
        <>
          <SectionTitle>Effect of each book</SectionTitle>
          <View style={s.list}>
            {books.map(b => (
              <Pressable key={b.id} onPress={() => navigation.navigate('Book', { id: b.id })} style={s.row}>
                <View style={[s.icon, { backgroundColor: colors.primarySoft }]}>
                  <Icon name="book-open" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>{b.name}</Text>
                  <Text style={s.sub}>
                    In {formatMoney(b.totalIn, currency)}  ·  Out {formatMoney(b.totalOut, currency)}
                  </Text>
                </View>
                <Text style={[s.amount, { color: b.balance < 0 ? colors.cashOut : colors.cashIn }]}>
                  {b.balance < 0 ? '-' : '+'}
                  {formatMoney(Math.abs(b.balance), currency)}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      <SectionTitle>Activity</SectionTitle>
      {activity && activity.length === 0 ? (
        <Empty icon="landmark" title="No activity yet" text="Cash in and cash out in your books show here." />
      ) : null}
      {groups.map(g => (
        <View key={g.key}>
          <Text style={s.day}>{g.title}</Text>
          <View style={s.list}>
            {g.items.map(a => {
              const isIn = a.type === 'in';
              const accent = a.categoryColor ?? colors.primary;
              return (
                <Pressable key={a.id} onPress={() => navigation.navigate('Entry', { id: a.id })} style={s.row}>
                  <View style={[s.icon, { backgroundColor: accent + '22' }]}>
                    <Icon name={a.categoryIcon ?? 'book-open'} size={18} color={accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={1}>
                      {a.bookName}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {formatTime(a.at)}
                      {`  ·  ${a.categoryName ?? (isIn ? 'Cash in' : 'Cash out')}`}
                      {a.note ? `  ·  ${a.note}` : ''}
                    </Text>
                  </View>
                  <Text style={[s.amount, { color: isIn ? colors.cashIn : colors.cashOut }]}>
                    {isIn ? '+' : '-'}
                    {formatMoney(a.amount, currency)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </>
  );
}

function WalletsPart() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currency = useStore(s => s.currency);
  const wallets = useLiveQuery(() => listPrivatePetties());
  if (!wallets) return null;

  const added = wallets.reduce((n, w) => n + w.totalIn, 0);
  const spent = wallets.reduce((n, w) => n + w.totalOut, 0);
  const removed = wallets.reduce((n, w) => n + w.removed, 0);
  const left = wallets.reduce((n, w) => n + w.balance, 0);

  return (
    <>
      <View style={s.walletCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="wallet" size={18} color={colors.yellow} />
          <Text style={s.walletLabel}>Independent wallets  ·  Left</Text>
        </View>
        <Text style={s.walletLeft}>{formatMoney(left, currency)}</Text>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={[s.stat, { marginRight: 8 }]}>
            <Text style={[s.statLabel, { color: colors.cashIn }]}>Total added</Text>
            <Text style={s.statValue}>{formatMoney(added, currency)}</Text>
          </View>
          <View style={s.stat}>
            <Text style={[s.statLabel, { color: colors.cashOut }]}>Total spent</Text>
            <Text style={s.statValue}>{formatMoney(spent, currency)}</Text>
          </View>
        </View>
        {removed > 0 ? <Text style={s.walletNote}>Removed {formatMoney(removed, currency)}</Text> : null}
      </View>
      <Text style={s.hint}>Not part of the bank. Wallets of a book are counted in their book.</Text>

      <SectionTitle>Each wallet</SectionTitle>
      {wallets.length === 0 ? (
        <Empty icon="wallet" title="No wallets yet" />
      ) : (
        <View style={s.list}>
          {wallets.map(w => (
            <Pressable key={w.id} onPress={() => navigation.navigate('Petty', { id: w.id })} style={s.row}>
              <View style={[s.icon, { backgroundColor: colors.yellowSoft }]}>
                <Icon name="wallet" size={18} color={colors.warn} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.title} numberOfLines={1}>
                  {w.name}
                </Text>
                <Text style={s.sub} numberOfLines={1}>
                  Added {formatMoney(w.totalIn, currency)}  ·  Spent {formatMoney(w.totalOut, currency)}
                </Text>
              </View>
              <Text style={[s.amount, { color: colors.text }]}>{formatMoney(w.balance, currency)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: '#F4ECE4', borderRadius: radius.pill, padding: 4, marginBottom: 12 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: radius.pill },
  tabOn: { backgroundColor: colors.card, ...shadow },
  tabText: { fontSize: 14, fontWeight: '700', color: colors.sub, marginLeft: 6 },
  list: { borderRadius: radius.lg, overflow: 'hidden', marginBottom: 6, backgroundColor: colors.card, ...shadow },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 15, fontWeight: '600', color: colors.text },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '700', marginLeft: 8 },
  day: { fontSize: 13, fontWeight: '800', color: colors.sub, marginTop: 12, marginBottom: 8 },
  walletCard: { backgroundColor: colors.bank, borderRadius: radius.lg, padding: 20, marginBottom: 8, ...shadow },
  walletLabel: { color: '#D6E0EC', fontSize: 14, fontWeight: '700', marginLeft: 8 },
  walletLeft: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', marginTop: 8 },
  stat: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: radius.md, padding: 10 },
  statLabel: { fontSize: 12, fontWeight: '700' },
  statValue: { fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 2 },
  walletNote: { color: '#D6E0EC', fontSize: 12, marginTop: 8 },
  hint: { fontSize: 12, color: colors.sub, marginBottom: 6, marginLeft: 4 },
});
