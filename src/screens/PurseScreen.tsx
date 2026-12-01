import React, { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  addEntry,
  categoryBreakdown,
  Entry,
  getBank,
  getLedgerInfo,
  getLedgerSummary,
  listEntries,
  returnedBySpend,
  addReturn,
} from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Empty, Loading, SectionTitle } from '../components/ui';
import { EntryRow } from '../components/EntryRow';
import { Breakdown } from '../components/Breakdown';
import { DateField, dayToISO } from '../components/DateField';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney, parseAmount } from '../utils/money';
import { dayKey, formatDayHeader, startOfDay } from '../utils/date';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Tab = 'spend' | 'added' | 'categories';

/**
 * A Perse: money is added to it (Add cash, from the main account or from somewhere else) and spent from it.
 * Two lists: what was spent, and when money was added. It can never go below 0.
 */
export function PurseView({ pettyId }: { pettyId: string }) {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const currency = useStore(s => s.currency);
  const [tab, setTab] = useState<Tab>('spend');
  const [cash, setCash] = useState<CashMode | null>(null);
  const ledger = { kind: 'petty' as const, id: pettyId };

  const info = useLiveQuery(() => getLedgerInfo(ledger), [pettyId]);
  const summary = useLiveQuery(() => getLedgerSummary(ledger), [pettyId]);
  const entries = useLiveQuery(() => listEntries(ledger, { limit: 1000 }), [pettyId]);
  const outRows = useLiveQuery(() => categoryBreakdown(ledger, 'out'), [pettyId]);
  const returned = useLiveQuery(() => returnedBySpend(pettyId), [pettyId]);

  if (!summary || info === undefined || !entries) return <Loading />;
  if (info === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Empty icon="info" title="This was deleted" />
      </View>
    );
  }

  const openEntry = (e: Entry) => nav.navigate('Entry', { id: e.id });
  const spends = entries.filter(e => e.type === 'out' && !e.source);
  // Cash added and cash removed (money back from returns shows on its spend instead)
  const added = entries.filter(e => (e.type === 'in' && e.source !== 'return') || (e.type === 'out' && !!e.source));
  const canSpend = summary.balance > 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
        <View style={s.hero}>
          <View style={s.ring} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Icon name="wallet" size={16} color="#FFFFFFCC" />
            <Text style={s.heroLabel}>{info.bookName ? `Perse of ${info.bookName}` : info.name}  ·  Left</Text>
          </View>
          <Text style={s.heroAmount}>{formatMoney(summary.balance, currency)}</Text>
          <View style={s.heroStats}>
            <View style={{ flex: 1 }}>
              <Text style={s.statLabel}>Added</Text>
              <Text style={s.statValue}>{formatMoney(summary.totalIn, currency)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.statLabel}>Spent</Text>
              <Text style={s.statValue}>{formatMoney(summary.totalOut, currency)}</Text>
            </View>
            {summary.removed > 0 ? (
              <View style={{ flex: 1 }}>
                <Text style={s.statLabel}>Removed</Text>
                <Text style={s.statValue}>{formatMoney(summary.removed, currency)}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={s.tabs}>
          {(
            [
              { k: 'spend', label: 'Spend', icon: 'arrow-up-right' },
              { k: 'added', label: 'Money added', icon: 'arrow-down-left' },
              { k: 'categories', label: 'Categories', icon: 'chart-pie' },
            ] as const
          ).map(t => (
            <Pressable key={t.k} onPress={() => setTab(t.k)} style={[s.tab, tab === t.k && s.tabOn]}>
              <Icon name={t.icon} size={15} color={tab === t.k ? colors.warn : colors.sub} />
              <Text style={[s.tabText, tab === t.k && { color: colors.text }]} numberOfLines={1}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'spend' ? (
          spends.length === 0 ? (
            <Empty
              icon="wallet"
              title="Nothing spent yet"
              text={
                canSpend
                  ? 'Use Spend below to record what the money was used for.'
                  : 'Add cash first (Money added tab), then record spending.'
              }
            />
          ) : (
            <DayList items={spends} currency={currency} onOpen={openEntry} returned={returned ?? {}} />
          )
        ) : tab === 'added' ? (
          added.length === 0 ? (
            <Empty
              icon="banknote"
              title="No money added yet"
              text="Use Add cash below. You choose where the money came from. Remove cash takes money back out."
            />
          ) : (
            <View style={s.list}>
              {added.map(e => (
                <EntryRow key={e.id} e={e} currency={currency} onPress={() => openEntry(e)} />
              ))}
            </View>
          )
        ) : (
          <Breakdown ledger={ledger} type="out" rows={outRows} currency={currency} onOpenEntry={openEntry} />
        )}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
        {tab === 'added' ? (
          <>
            <Button
              title="Add cash"
              icon="plus"
              color={colors.cashIn}
              onPress={() => setCash('add')}
              style={{ flex: 1, marginRight: 8 }}
            />
            <Button
              title="Remove cash"
              icon="minus"
              color={colors.bank}
              disabled={!canSpend}
              onPress={() => setCash('remove')}
              style={{ flex: 1 }}
            />
          </>
        ) : (
          <Button
            title="Spend"
            icon="minus"
            color={colors.cashOut}
            disabled={!canSpend}
            onPress={() => nav.navigate('Entry', { kind: 'petty', ledgerId: pettyId, type: 'out' })}
            style={{ flex: 1 }}
          />
        )}
      </View>
      <CashModal pettyId={cash ? pettyId : null} mode={cash ?? 'add'} onClose={() => setCash(null)} />
    </View>
  );
}

function DayList({
  items,
  currency,
  onOpen,
  returned,
}: {
  items: Entry[];
  currency: string;
  onOpen: (e: Entry) => void;
  returned: Record<string, number>;
}) {
  const groups: { key: string; title: string; total: number; items: Entry[] }[] = [];
  for (const e of items) {
    const k = dayKey(e.at);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) {
      g = { key: k, title: formatDayHeader(e.at), total: 0, items: [] };
      groups.push(g);
    }
    g.total += e.amount;
    g.items.push(e);
  }
  return (
    <>
      {groups.map(g => (
        <View key={g.key}>
          <SectionTitle right={<Text style={s.dayTotal}>-{formatMoney(g.total, currency)}</Text>}>{g.title}</SectionTitle>
          <View style={s.list}>
            {g.items.map(e => (
              <EntryRow key={e.id} e={e} currency={currency} onPress={() => onOpen(e)} returned={returned[e.id]} />
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

/** "Returned": money back for a Perse spend (all of it or part). Open it by passing the spend. */
export function ReturnModal({ spend, left, onClose }: { spend: Entry | null; left: number; onClose: () => void }) {
  const currency = useStore(s => s.currency);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState<Date | null>(startOfDay());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const spendId = spend?.id ?? null;
  if (spendId !== openFor) {
    setOpenFor(spendId);
    if (spend) {
      setAmount((left / 100).toFixed(2));
      setDay(startOfDay());
      setNote('');
      setError(null);
      setSaving(false);
    }
  }

  const save = async () => {
    const parsed = parseAmount(amount);
    if (!spend) return;
    if (!parsed) return setError('Enter an amount');
    if (parsed > left) return setError(`Only ${formatMoney(left, currency)} can still be returned`);
    setSaving(true);
    try {
      await addReturn({ spendId: spend.id, amount: parsed, note, at: day ? dayToISO(day) : undefined });
      await dataChanged();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!spend} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <Pressable style={s.overlay} onPress={onClose}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <Text style={s.sheetTitle} numberOfLines={1}>
                  Returned
                </Text>
                <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
                  <Icon name="x" size={22} color={colors.sub} />
                </Pressable>
              </View>
              <Text style={[s.leftHint, { marginTop: 0 }]}>
                Money back goes into the Perse. Up to {formatMoney(left, currency)} can be returned.
              </Text>
              <View style={[s.amountRow, { borderBottomColor: colors.cashIn }]}>
                <Text style={s.currency}>{currency}</Text>
                <TextInput
                  value={amount}
                  onChangeText={t => {
                    setAmount(t.replace(/[^0-9.,]/g, ''));
                    setError(null);
                  }}
                  placeholder="0"
                  placeholderTextColor={colors.faint}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  style={[s.amount, { color: colors.cashIn }]}
                />
              </View>
              <DateField label="Date returned" value={day} onChange={setDay} accent={colors.cashIn} />
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Note (optional)"
                placeholderTextColor={colors.faint}
                style={s.note}
              />
              {error ? <Text style={s.error}>{error}</Text> : null}
              <Button
                title="Save return"
                icon="check"
                color={colors.cashIn}
                onPress={save}
                loading={saving}
                style={{ marginTop: 12 }}
              />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type CashMode = 'add' | 'remove';

/** Add cash to a Perse (from the main account / somewhere else). Open it by passing a pettyId. */
export function AddCashModal({ pettyId, onClose }: { pettyId: string | null; onClose: () => void }) {
  return <CashModal pettyId={pettyId} mode="add" onClose={onClose} />;
}

/**
 * Pop-up to add cash to a Perse, or remove cash from it (not a spend: money taken back out, to the main account
 * or somewhere else). Amount, where from / to, date, note.
 */
export function CashModal({ pettyId, mode, onClose }: { pettyId: string | null; mode: CashMode; onClose: () => void }) {
  const isAdd = mode === 'add';
  const accent = isAdd ? colors.cashIn : colors.bank;
  const currency = useStore(s => s.currency);
  const [amount, setAmount] = useState('');
  const [fromMain, setFromMain] = useState<boolean | null>(null);
  const [day, setDay] = useState<Date | null>(startOfDay());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (pettyId !== openFor) {
    setOpenFor(pettyId);
    if (pettyId) {
      setAmount('');
      setFromMain(null);
      setDay(startOfDay());
      setNote('');
      setError(null);
      setSaving(false);
    }
  }
  const info = useLiveQuery(
    () => (pettyId ? getLedgerInfo({ kind: 'petty', id: pettyId }) : Promise.resolve(null)),
    [pettyId],
  );
  const summary = useLiveQuery(
    () => (pettyId ? getLedgerSummary({ kind: 'petty', id: pettyId }) : Promise.resolve(null)),
    [pettyId],
  );
  const bank = useLiveQuery(() => getBank());
  const bankName = bank?.name ?? 'main account';
  const left = summary?.balance ?? 0;

  const save = async () => {
    const parsed = parseAmount(amount);
    if (!pettyId) return;
    if (!parsed) return setError('Enter an amount');
    if (!isAdd && parsed > left) {
      return setError(left > 0 ? `Only ${formatMoney(left, currency)} left in this Perse` : 'Nothing left in this Perse');
    }
    if (fromMain === null) return setError(isAdd ? 'Choose where the money came from' : 'Choose where the money goes');
    setSaving(true);
    try {
      await addEntry({
        kind: 'petty',
        id: pettyId,
        type: isAdd ? 'in' : 'out',
        amount: parsed,
        categoryId: null,
        note,
        fromMain,
        at: day ? dayToISO(day) : undefined,
      });
      await dataChanged();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!pettyId} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <Pressable style={s.overlay} onPress={onClose}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <Text style={s.sheetTitle} numberOfLines={1}>
                  {isAdd ? 'Add cash' : 'Remove cash'}
                  {info ? `${isAdd ? ' to ' : ' from '}${info.name}` : ''}
                </Text>
                <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
                  <Icon name="x" size={22} color={colors.sub} />
                </Pressable>
              </View>

              <View style={[s.amountRow, { borderBottomColor: accent }]}>
                <Text style={s.currency}>{currency}</Text>
                <TextInput
                  value={amount}
                  onChangeText={t => {
                    setAmount(t.replace(/[^0-9.,]/g, ''));
                    setError(null);
                  }}
                  placeholder="0"
                  placeholderTextColor={colors.faint}
                  keyboardType="decimal-pad"
                  autoFocus
                  style={[s.amount, { color: accent }]}
                />
              </View>
              {!isAdd && summary ? <Text style={s.leftHint}>Left in this Perse: {formatMoney(left, currency)}</Text> : null}

              <Text style={s.label}>{isAdd ? 'Where is it from?' : 'Where does it go?'}</Text>
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setFromMain(true);
                  setError(null);
                }}
                style={[s.option, fromMain === true && s.optionOn]}>
                <Icon name="landmark" size={18} color={fromMain === true ? '#FFFFFF' : colors.bank} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[s.optTitle, fromMain === true && { color: '#FFFFFF' }]}>
                    {isAdd ? 'From' : 'Back to'} {bankName}
                  </Text>
                  <Text style={[s.optSub, fromMain === true && { color: '#D6E0EC' }]}>
                    {info?.bookId
                      ? `${isAdd ? 'Reduces' : 'Adds to'} ${bankName}; shows as "Perse" in ${info.bookName}'s cash ${isAdd ? 'out' : 'in'}`
                      : `${isAdd ? 'Reduces' : 'Adds to'} ${bankName}`}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setFromMain(false);
                  setError(null);
                }}
                style={[s.option, fromMain === false && s.optionOn]}>
                <Icon name="banknote" size={18} color={fromMain === false ? '#FFFFFF' : colors.bank} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[s.optTitle, fromMain === false && { color: '#FFFFFF' }]}>
                    {isAdd ? 'From somewhere else' : 'Somewhere else'}
                  </Text>
                  <Text style={[s.optSub, fromMain === false && { color: '#D6E0EC' }]}>
                    Only this Perse goes {isAdd ? 'up' : 'down'}
                  </Text>
                </View>
              </Pressable>

              <View style={{ marginTop: 12 }}>
                <DateField label="Date" value={day} onChange={setDay} accent={accent} />
              </View>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Note (optional)"
                placeholderTextColor={colors.faint}
                style={s.note}
              />
              {error ? <Text style={s.error}>{error}</Text> : null}
              <Button
                title={isAdd ? 'Add cash' : 'Remove cash'}
                icon="check"
                color={accent}
                onPress={save}
                loading={saving}
                style={{ marginTop: 12 }}
              />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  hero: { backgroundColor: colors.warn, borderRadius: radius.lg, padding: 20, marginBottom: 12, overflow: 'hidden', ...shadow },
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
  heroLabel: { color: '#FFFFFFCC', fontSize: 13, fontWeight: '600', marginLeft: 6 },
  heroAmount: { color: '#FFFFFF', fontSize: 32, fontWeight: '800', marginTop: 4 },
  heroStats: { flexDirection: 'row', marginTop: 14 },
  statLabel: { color: '#FFFFFFBB', fontSize: 12 },
  statValue: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', marginTop: 2 },
  tabs: { flexDirection: 'row', backgroundColor: '#F4ECE4', borderRadius: radius.pill, padding: 4, marginBottom: 6 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: radius.pill },
  tabOn: { backgroundColor: colors.card, ...shadow },
  tabText: { fontSize: 13, fontWeight: '700', color: colors.sub, marginLeft: 5, flexShrink: 1 },
  list: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.card, ...shadow },
  dayTotal: { fontSize: 13, fontWeight: '700', color: colors.cashOut },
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
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: 28,
    maxHeight: '92%',
  },
  sheetTitle: { flex: 1, fontSize: 19, fontWeight: '900', color: colors.text },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: colors.cashIn, marginBottom: 14 },
  currency: { fontSize: 20, fontWeight: '700', color: colors.sub, marginRight: 10 },
  amount: { flex: 1, fontSize: 34, fontWeight: '800', color: colors.cashIn, paddingVertical: 4 },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  leftHint: { fontSize: 13, color: colors.sub, marginTop: -8, marginBottom: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    padding: 12,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionOn: { backgroundColor: colors.bank, borderColor: colors.bank },
  optTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  optSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  note: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  error: { color: colors.danger, marginTop: 8, fontWeight: '600' },
});
