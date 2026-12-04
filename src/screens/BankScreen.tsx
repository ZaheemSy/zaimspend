import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { addBankTxn, BankActivity, deleteBankTxn, EntryType, getBank, listBankActivity, listBooks } from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { BankCard } from '../components/BankCard';
import { BankSetupView } from './BankSetupScreen';
import { Button, Card, Empty, Field, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney, parseAmount } from '../utils/money';
import { dayKey, formatDayHeader, formatTime } from '../utils/date';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';

const BANK_KIND: Record<string, { title: string; icon: string }> = {
  opening: { title: 'Opening balance', icon: 'banknote' },
  deposit: { title: 'Deposit', icon: 'arrow-down-left' },
  withdraw: { title: 'Withdrawal', icon: 'arrow-up-right' },
  petty: { title: 'To wallet', icon: 'wallet' },
};

export function BankScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currency = useStore(s => s.currency);
  const bank = useLiveQuery(() => getBank());
  const books = useLiveQuery(() => listBooks());
  const activity = useLiveQuery(() => listBankActivity());
  const [mode, setMode] = useState<EntryType | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const parsed = parseAmount(amount);
    if (!parsed || !mode) {
      setError('Enter an amount');
      return;
    }
    await addBankTxn({ type: mode, amount: parsed, note });
    await dataChanged();
    setMode(null);
    setAmount('');
    setNote('');
    setError(null);
  };

  const onPressActivity = (a: BankActivity) => {
    if (a.src === 'book') {
      navigation.navigate('Entry', { id: a.id });
      return;
    }
    const k = BANK_KIND[a.kind ?? ''] ?? BANK_KIND.deposit;
    Alert.alert(
      `Delete ${k.title.toLowerCase()}?`,
      a.kind === 'petty'
        ? `The matching cash in on ${a.pettyName ?? 'the wallet'} is deleted too.`
        : `${formatMoney(a.amount, currency)} will be removed from the bank history.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteBankTxn(a.id);
            await dataChanged();
          },
        },
      ],
    );
  };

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

  // First time on the Bank tab: set up the account here.
  if (bank && !bank.isSetup) return <BankSetupView />;

  return (
    <Screen>
      {bank ? <BankCard bank={bank} currency={currency} /> : null}

      <View style={{ flexDirection: 'row', marginBottom: 12 }}>
        <Button
          title="Deposit"
          icon="plus"
          kind={mode === 'in' ? 'primary' : 'secondary'}
          onPress={() => setMode(m => (m === 'in' ? null : 'in'))}
          style={{ flex: 1, marginRight: 8 }}
        />
        <Button
          title="Withdraw"
          icon="minus"
          kind={mode === 'out' ? 'primary' : 'secondary'}
          color={colors.cashOut}
          onPress={() => setMode(m => (m === 'out' ? null : 'out'))}
          style={{ flex: 1 }}
        />
      </View>

      {mode ? (
        <Card>
          <Text style={s.formTitle}>{mode === 'in' ? 'Deposit to bank' : 'Withdraw from bank'}</Text>
          <Text style={s.formSub}>Not part of any book. Use a book to track business cash in and cash out.</Text>
          <Field
            label={`Amount (${currency})`}
            value={amount}
            onChangeText={t => {
              setAmount(t.replace(/[^0-9.,]/g, ''));
              setError(null);
            }}
            keyboardType="decimal-pad"
            autoFocus
            placeholder="0"
          />
          <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
          {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
          <Button title="Save" icon="check" color={mode === 'in' ? colors.cashIn : colors.cashOut} onPress={save} />
        </Card>
      ) : null}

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
      {activity && activity.length === 0 ? <Empty icon="landmark" title="No activity yet" /> : null}
      {groups.map(g => (
        <View key={g.key}>
          <Text style={s.day}>{g.title}</Text>
          <View style={s.list}>
            {g.items.map(a => {
              const isIn = a.type === 'in';
              const k = a.src === 'bank' ? BANK_KIND[a.kind ?? ''] ?? BANK_KIND.deposit : null;
              const accent = a.src === 'book' ? a.categoryColor ?? colors.primary : colors.bank;
              return (
                <Pressable key={`${a.src}:${a.id}`} onPress={() => onPressActivity(a)} style={s.row}>
                  <View style={[s.icon, { backgroundColor: accent + '22' }]}>
                    <Icon name={k ? k.icon : a.categoryIcon ?? 'book-open'} size={18} color={accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={1}>
                      {a.kind === 'petty' && a.pettyName ? `${isIn ? 'From' : 'To'} ${a.pettyName}` : k ? k.title : a.bookName}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {formatTime(a.at)}
                      {a.src === 'book' ? `  ·  ${a.categoryName ?? (isIn ? 'Cash in' : 'Cash out')}` : ''}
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
    </Screen>
  );
}

const s = StyleSheet.create({
  formTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  formSub: { fontSize: 13, color: colors.sub, marginTop: 4, marginBottom: 12 },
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
});
