import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KIND_CATEGORY, PaidRecord, PaidState, payReminder, PayKind, Reminder } from '../db/reminders';
import { listBooks, listPrivatePetties } from '../db/repo';
import { listKankPeople } from '../db/kanks';
import { useLiveQuery, useStore } from '../store/useStore';
import { Button, Chip, Field } from './ui';
import { BookPicker } from './BookPicker';
import { CategoryPicker } from './CategoryPicker';
import { DateField, dayToISO } from './DateField';
import { Icon } from './Icon';
import { colors, radius } from '../theme';
import { formatMoney, parseAmount, toInputString } from '../utils/money';
import { startOfDay } from '../utils/date';

const OPTIONS: { key: PayKind; label: string; icon: string; sub: string }[] = [
  { key: 'book', label: 'Book', icon: 'book-open', sub: 'Cash out in a book' },
  { key: 'petty', label: 'Wallet', icon: 'wallet', sub: 'Spend from a wallet' },
  { key: 'bank', label: 'Bank', icon: 'landmark', sub: 'Bank withdrawal' },
  { key: 'kank', label: 'Kanks', icon: 'hand-coins', sub: 'Paying back a person' },
  { key: 'none', label: "Don't record", icon: 'circle-check', sub: 'Only mark it paid' },
];

export interface PayResult {
  next: string | null;
  state: PaidState;
  record: PaidRecord;
  /** "from Shop book", "from the bank"… for the Undo bar. */
  where: string;
}

/**
 * "Paid" on a reminder: amount, date and where to record the money (book / wallet / bank / Kanks / nowhere).
 * Opens with what was picked last time for this reminder.
 */
export function PayModal({
  reminder: r,
  onClose,
  onDone,
}: {
  reminder: Reminder | null;
  onClose: () => void;
  onDone: (res: PayResult) => void;
}) {
  const currency = useStore(s => s.currency);
  const books = useLiveQuery(() => listBooks());
  const wallets = useLiveQuery(async () => {
    const [own, bs] = await Promise.all([listPrivatePetties(), listBooks()]);
    return [
      ...own.map(p => ({ id: p.id, name: p.name, left: p.balance })),
      ...bs.map(b => ({ id: b.pettyId, name: `Wallet of ${b.name}`, left: b.pettyBalance })),
    ];
  });
  const people = useLiveQuery(() => listKankPeople());

  const [kind, setKind] = useState<PayKind>('book');
  const [target, setTarget] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState<Date | null>(startOfDay());
  const [newPerson, setNewPerson] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Fill in when opened for a reminder: last time's choice, else a guess from the type.
  const openedFor = r?.id ?? null;
  useEffect(() => {
    if (!r) return;
    const k: PayKind = r.payKind ?? 'book';
    setKind(k);
    setTarget(r.payKind === k ? r.payTarget : null);
    setCategory(r.payCategory ?? KIND_CATEGORY[r.kind]);
    setAmount(r.amount ? toInputString(r.amount) : '');
    setDay(startOfDay());
    setNewPerson('');
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedFor]);

  // No books yet: "Book" can't be used, so start on the bank.
  const noBooks = !!books && books.length === 0;
  useEffect(() => {
    if (noBooks && kind === 'book') setKind('bank');
  }, [noBooks, kind]);

  if (!r) return null;

  const pick = (k: PayKind) => {
    setKind(k);
    setTarget(r.payKind === k ? r.payTarget : null);
    setError(null);
  };

  const minor = amount.trim() ? parseAmount(amount) : null;
  const wallet = wallets?.find(w => w.id === target);
  const person = people?.find(p => p.id === target);
  const owing = [...(people ?? [])].sort((a, b) => b.toGive - a.toGive || a.name.localeCompare(b.name)).slice(0, 12);

  const save = async () => {
    setError(null);
    if (kind !== 'none' && (minor == null || minor <= 0)) return setError('Enter the amount paid');
    if (kind === 'petty' && wallet && minor != null && minor > wallet.left) {
      return setError(wallet.left > 0 ? `Only ${formatMoney(wallet.left, currency)} left in this wallet` : 'Nothing left in this wallet');
    }
    setSaving(true);
    try {
      const res = await payReminder(r.id, {
        kind,
        targetId: kind === 'kank' && newPerson.trim() ? null : target,
        personName: newPerson,
        categoryId: category,
        amount: minor ?? 0,
        at: dayToISO(day ?? startOfDay()),
      });
      const book = books?.find(b => b.id === target);
      const where =
        kind === 'book'
          ? ` · ${book?.name ?? 'book'}`
          : kind === 'petty'
          ? ` · ${wallet?.name ?? 'wallet'}`
          : kind === 'bank'
          ? ' · from the bank'
          : kind === 'kank'
          ? ` · to ${person?.name ?? newPerson.trim()}`
          : '';
      onDone({ ...res, where });
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <Pressable style={s.overlay} onPress={onClose} />
        <View style={s.sheet}>
          <View style={s.grab} />
          <View style={s.head}>
            <View style={s.headIcon}>
              <Icon name="check" size={20} color={colors.cashIn} strokeWidth={3} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Mark paid</Text>
              <Text style={s.sub} numberOfLines={1}>
                {r.title}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <Icon name="x" size={22} color={colors.sub} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
            <Text style={s.label}>Record it in</Text>
            <View style={s.options}>
              {OPTIONS.map(o => {
                const on = kind === o.key;
                const off = o.key === 'book' && noBooks;
                return (
                  <Pressable
                    key={o.key}
                    disabled={!!off}
                    onPress={() => pick(o.key)}
                    style={[s.opt, on && s.optOn, off && { opacity: 0.4 }]}>
                    <Icon name={o.icon} size={20} color={on ? '#FFFFFF' : colors.primary} />
                    <Text style={[s.optLabel, on && { color: '#FFFFFF' }]} numberOfLines={1}>
                      {o.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={s.hint}>{OPTIONS.find(o => o.key === kind)?.sub}</Text>

            {kind !== 'none' ? (
              <View style={s.row2}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Field label={`Amount (${currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
                </View>
              </View>
            ) : null}
            {kind !== 'none' ? <DateField label="Paid on" value={day} onChange={setDay} /> : null}

            {kind === 'book' ? (
              <>
                <Text style={s.label}>Book</Text>
                <BookPicker value={target} onChange={setTarget} />
                <Text style={[s.label, { marginTop: 12 }]}>Category</Text>
                <CategoryPicker type="out" value={category} onChange={setCategory} />
              </>
            ) : null}

            {kind === 'petty' ? (
              <>
                <Text style={s.label}>Wallet</Text>
                {wallets?.length ? (
                  <View style={s.wrap}>
                    {wallets.map(w => (
                      <Chip
                        key={w.id}
                        icon="wallet"
                        label={`${w.name} · ${formatMoney(w.left, currency)}`}
                        selected={target === w.id}
                        color={colors.warn}
                        onPress={() => setTarget(w.id)}
                      />
                    ))}
                  </View>
                ) : (
                  <Text style={s.hint}>No wallets yet.</Text>
                )}
                <Text style={[s.label, { marginTop: 4 }]}>Category</Text>
                <CategoryPicker type="out" value={category} onChange={setCategory} />
              </>
            ) : null}

            {kind === 'bank' ? <Text style={s.info}>The bank balance goes down by this amount.</Text> : null}

            {kind === 'kank' ? (
              <>
                <Text style={s.label}>Who did you pay?</Text>
                <View style={s.wrap}>
                  {owing.map(p => (
                    <Chip
                      key={p.id}
                      icon="user"
                      label={p.toGive > 0 ? `${p.name} · you owe ${formatMoney(p.toGive, currency)}` : p.name}
                      selected={target === p.id && !newPerson.trim()}
                      color={colors.purple}
                      onPress={() => {
                        setTarget(p.id);
                        setNewPerson('');
                      }}
                    />
                  ))}
                </View>
                <Field label="Or a new person" value={newPerson} onChangeText={setNewPerson} placeholder="Name" />
                <Text style={s.hint}>Saved in Kanks as a payment back to them (money you had borrowed).</Text>
              </>
            ) : null}

            {kind === 'none' ? (
              <Text style={s.info}>Only the reminder is marked paid. No balance changes.</Text>
            ) : null}

            {error ? <Text style={s.err}>{error}</Text> : null}
          </ScrollView>

          <Button title="Mark paid" icon="check" color={colors.cashIn} onPress={save} loading={saving} style={{ marginTop: 8 }} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: 16,
    paddingBottom: 20,
    maxHeight: '88%',
  },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: 8, marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  headIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.cashInSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  title: { fontSize: 18, fontWeight: '900', color: colors.text },
  sub: { fontSize: 13, color: colors.sub, marginTop: 1 },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  options: { flexDirection: 'row', marginHorizontal: -3 },
  opt: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    marginHorizontal: 3,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  optLabel: { fontSize: 11, fontWeight: '800', color: colors.text, marginTop: 4 },
  hint: { fontSize: 12, color: colors.sub, marginTop: 6, marginBottom: 10 },
  info: {
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
  },
  row2: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  err: { color: colors.danger, marginTop: 6 },
});
