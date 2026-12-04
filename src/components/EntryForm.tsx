import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  addEntry,
  Entry,
  EntryType,
  getBank,
  getEntry,
  getLedgerInfo,
  getLedgerSummary,
  LedgerRef,
  listLedgers,
  setQuickLedger,
  updateEntry,
} from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { CategoryPicker, SubcategoryPicker } from './CategoryPicker';
import { PartyPicker } from './PartyPicker';
import { BookPicker } from './BookPicker';
import { Button, Chip } from './ui';
import { Icon } from './Icon';
import { colors, radius } from '../theme';
import { formatMoney, parseAmount, toInputString } from '../utils/money';
import { formatDateTime } from '../utils/date';
import { PETTY_CATEGORY_ID } from '../db/database';

/**
 * Add or edit a cash in / cash out for a book or a Perse.
 * Used by the in-app entry screen and the widget quick-add popup (with the ledger picker).
 */
export function EntryForm({
  ledger: initialLedger,
  type: initialType,
  editId,
  initialAmount,
  allowLedgerPick,
  pickBook,
  onDone,
  onCancel,
}: {
  ledger?: LedgerRef;
  type?: EntryType;
  editId?: string;
  initialAmount?: string;
  allowLedgerPick?: boolean;
  /** Home Cash in / Cash out pop-up: pick a book first (nothing picked by default); the type is fixed. */
  pickBook?: boolean;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const currency = useStore(s => s.currency);
  const [ledger, setLedger] = useState<LedgerRef | undefined>(initialLedger);
  const [type, setType] = useState<EntryType>(initialType ?? 'out');
  const [amount, setAmount] = useState(initialAmount ?? '');
  const [note, setNote] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [firmId, setFirmId] = useState<string | null>(null);
  const [fromMain, setFromMain] = useState<boolean | null>(null);
  const [existing, setExisting] = useState<Entry | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!editId) return;
    getEntry(editId).then(e => {
      if (!e) return;
      setExisting(e);
      setLedger({ kind: e.ledgerKind, id: e.ledgerId });
      setType(e.type);
      setAmount(toInputString(e.amount));
      setNote(e.note ?? '');
      setCategoryId(e.categoryId);
      setSubcategoryId(e.subcategoryId);
      setPersonId(e.personId);
      setFirmId(e.firmId);
    });
  }, [editId]);

  const ledgers = useLiveQuery(() => (allowLedgerPick ? listLedgers() : Promise.resolve([])), [allowLedgerPick]);
  const info = useLiveQuery(() => (ledger ? getLedgerInfo(ledger) : Promise.resolve(null)), [ledger?.kind, ledger?.id]);
  const summary = useLiveQuery(
    () => (ledger ? getLedgerSummary(ledger) : Promise.resolve(null)),
    [ledger?.kind, ledger?.id],
  );
  const bank = useLiveQuery(() => getBank());
  const isPetty = ledger?.kind === 'petty';
  const isSpend = isPetty && type === 'out';
  const isRemoval = isPetty && type === 'out' && !!existing?.source; // "Remove cash" (edited here, added in the pop-up)
  const isReturn = existing?.source === 'return'; // money back for a returned spend (category follows the spend)
  const isAddCash = (isPetty && type === 'in') || isRemoval; // moving cash / money back: no category / person / firm
  // What the Perse has left for this spend (when editing, the spend's own amount is given back first).
  const perseLeft =
    isSpend && summary ? summary.balance + (existing && existing.type === 'out' ? existing.amount : 0) : null;
  const labels = isPetty
    ? { in: 'Add cash', out: 'Spend' }
    : { in: 'Cash in', out: 'Cash out' };

  const parsed = parseAmount(amount);
  const isEdit = !!editId;
  const asksSource = !isEdit && ledger?.kind === 'petty' && type === 'in';
  const isBookPettyLine = existing?.ledgerKind === 'book' && !!existing.linkId;
  // New book cash out with category "Wallet": the money goes into this book's wallet (no sub-category / person / firm).
  const walletOption = !isEdit && ledger?.kind === 'book' && type === 'out';
  const toWallet = walletOption && categoryId === PETTY_CATEGORY_ID;
  const isFundedPetty = existing?.ledgerKind === 'petty' && existing.source === 'bank';

  let after: number | null = null;
  if (summary && parsed) {
    const base = summary.balance - (existing ? (existing.type === 'in' ? existing.amount : -existing.amount) : 0);
    after = type === 'in' ? base + parsed : base - parsed;
  }

  const save = async () => {
    if (!ledger) {
      setError(pickBook ? 'Pick a book' : 'Choose where this goes');
      return;
    }
    if (!parsed) {
      setError('Enter an amount');
      amountRef.current?.focus();
      return;
    }
    if (perseLeft !== null && parsed > perseLeft && (!existing || parsed > existing.amount)) {
      setError(perseLeft > 0 ? `Only ${formatMoney(perseLeft, currency)} left in this wallet` : 'Nothing left in this wallet');
      return;
    }
    if (asksSource && fromMain === null) {
      setError('Answer: is this taken from the main account?');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (isEdit && editId) {
        await updateEntry(editId, {
          amount: parsed,
          note,
          categoryId,
          subcategoryId,
          personId,
          firmId,
        });
      } else {
        await addEntry({
          ...ledger,
          type,
          amount: parsed,
          categoryId,
          subcategoryId,
          personId,
          firmId,
          note,
          fromMain: asksSource ? !!fromMain : undefined,
        });
        if (allowLedgerPick) await setQuickLedger(ledger);
      }
      await dataChanged();
      onDone();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const accent = type === 'in' ? colors.cashIn : colors.cashOut;
  const bankName = bank?.name ?? 'main account';

  return (
    <View>
      {pickBook && !isEdit ? (
        <View style={{ marginBottom: 14 }}>
          <Text style={s.label}>Book</Text>
          <BookPicker
            value={ledger?.kind === 'book' ? ledger.id : null}
            onChange={id => {
              setLedger({ kind: 'book', id });
              setError(null);
            }}
          />
        </View>
      ) : null}

      {allowLedgerPick && !isEdit ? (
        <>
          <Text style={s.label}>Add to</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {(ledgers ?? []).map(l => (
              <Chip
                key={`${l.kind}:${l.id}`}
                label={l.name}
                icon={l.kind === 'book' ? 'book-open' : 'wallet'}
                selected={ledger?.kind === l.kind && ledger.id === l.id}
                onPress={() => {
                  setLedger({ kind: l.kind, id: l.id });
                  setFromMain(null);
                }}
              />
            ))}
          </ScrollView>
        </>
      ) : null}

      {pickBook && !isEdit ? null : !isEdit ? (
        <View style={s.segment}>
          {(['in', 'out'] as EntryType[]).map(t => {
            const on = type === t;
            const c = t === 'in' ? colors.cashIn : colors.cashOut;
            return (
              <Pressable
                key={t}
                onPress={() => {
                  setType(t);
                  setCategoryId(null);
                  setSubcategoryId(null);
                }}
                style={[s.segBtn, on && { backgroundColor: c }]}>
                <Icon name={t === 'in' ? 'arrow-down-left' : 'arrow-up-right'} size={16} color={on ? '#FFFFFF' : c} />
                <Text style={[s.segText, { color: on ? '#FFFFFF' : c }]}>{labels[t]}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text style={s.meta}>
          {isReturn ? 'Returned (money back)' : isRemoval ? 'Remove cash' : labels[type]}
          {info ? `  ·  ${info.name}` : ''}
          {existing ? `  ·  ${formatDateTime(existing.at)}` : ''}
        </Text>
      )}

      <View style={[s.amountRow, { borderBottomColor: accent }]}>
        <Text style={s.currency}>{currency}</Text>
        <TextInput
          ref={amountRef}
          value={amount}
          onChangeText={t => {
            setAmount(t.replace(/[^0-9.,]/g, ''));
            setError(null);
          }}
          placeholder="0"
          placeholderTextColor={colors.faint}
          keyboardType="decimal-pad"
          autoFocus={!isEdit && !pickBook}
          selectTextOnFocus
          style={[s.amount, { color: accent }]}
          returnKeyType="done"
        />
      </View>
      {after !== null && info ? (
        <Text style={[s.hint, after < 0 && { color: colors.danger }]}>
          {isSpend ? `Left in ${info.name} after this` : `${info.name} after this`}: {formatMoney(after, currency)}
        </Text>
      ) : null}

      {asksSource ? (
        <View style={s.question}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
            <Icon name="link" size={16} color={colors.bank} />
            <Text style={s.qTitle}>Is this taken from the main account?</Text>
          </View>
          <Pressable onPress={() => setFromMain(true)} style={[s.option, fromMain === true && s.optionOn]}>
            <Icon name="landmark" size={18} color={fromMain === true ? '#FFFFFF' : colors.bank} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={[s.optTitle, fromMain === true && { color: '#FFFFFF' }]}>Yes, from {bankName}</Text>
              <Text style={[s.optSub, fromMain === true && { color: '#D6E0EC' }]}>
                {info?.bookId
                  ? `Reduces ${bankName} and shows as "Wallet" in ${info.bookName}'s cash out`
                  : `Reduces ${bankName} directly`}
              </Text>
            </View>
          </Pressable>
          <Pressable onPress={() => setFromMain(false)} style={[s.option, fromMain === false && s.optionOn]}>
            <Icon name="banknote" size={18} color={fromMain === false ? '#FFFFFF' : colors.bank} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={[s.optTitle, fromMain === false && { color: '#FFFFFF' }]}>No, from somewhere else</Text>
              <Text style={[s.optSub, fromMain === false && { color: '#D6E0EC' }]}>Only this wallet goes up</Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      {isBookPettyLine || isFundedPetty ? (
        <View style={s.info}>
          <Icon name="info" size={16} color={colors.warn} />
          <Text style={s.infoText}>
            {isBookPettyLine
              ? 'This is money given to the wallet from this book. Changing the amount updates the wallet too; deleting removes both.'
              : `${isRemoval ? 'Sent back to' : 'Taken from'} ${bankName}. Changing the amount updates the other side too; deleting removes both.`}
          </Text>
        </View>
      ) : null}

      {!isBookPettyLine && !isAddCash ? (
        <View style={{ marginTop: 14 }}>
          <Text style={s.label}>Category</Text>
          <CategoryPicker
            type={type}
            walletOption={walletOption}
            value={categoryId}
            onChange={id => {
              setCategoryId(id);
              setSubcategoryId(null);
            }}
          />
          {toWallet ? (
            <Text style={s.walletHint}>
              Goes into the wallet of {info?.name ?? 'this book'} (Money added there), and shows in this book as a Wallet
              cash out.
            </Text>
          ) : categoryId ? (
            <View style={{ marginTop: 6 }}>
              <Text style={s.label}>Sub-category (optional)</Text>
              <SubcategoryPicker categoryId={categoryId} value={subcategoryId} onChange={setSubcategoryId} />
            </View>
          ) : null}
        </View>
      ) : null}

      {!isAddCash && !toWallet ? (
        <View style={{ marginTop: 10 }}>
          <PartyPicker kind="person" value={personId} onChange={setPersonId} />
          <PartyPicker kind="firm" value={firmId} onChange={setFirmId} />
        </View>
      ) : null}

      <Text style={[s.label, { marginTop: 10 }]}>Notes (optional)</Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Write anything about this entry. New lines are kept."
        placeholderTextColor={colors.faint}
        style={[s.note, s.notes]}
        multiline
        textAlignVertical="top"
        maxLength={2000}
      />

      {error ? <Text style={s.error}>{error}</Text> : null}

      <View style={{ flexDirection: 'row', marginTop: 14 }}>
        {onCancel ? <Button title="Cancel" kind="ghost" onPress={onCancel} style={{ flex: 1, marginRight: 8 }} /> : null}
        <Button
          title={isEdit ? 'Save changes' : pickBook ? labels[type] : `Save ${labels[type].toLowerCase()}`}
          icon="check"
          color={accent}
          onPress={save}
          loading={saving}
          style={{ flex: 2 }}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  walletHint: { color: colors.sub, fontSize: 12.5, lineHeight: 18, marginTop: 6 },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  meta: { color: colors.sub, marginBottom: 10, fontWeight: '600' },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: 4,
    marginTop: 4,
    marginBottom: 14,
  },
  segBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  segText: { fontSize: 15, fontWeight: '700', marginLeft: 6 },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, paddingBottom: 4 },
  currency: { fontSize: 22, fontWeight: '700', color: colors.sub, marginRight: 10 },
  amount: { flex: 1, fontSize: 38, fontWeight: '800', paddingVertical: 4 },
  hint: { fontSize: 13, color: colors.sub, marginTop: 6 },
  question: { marginTop: 16, backgroundColor: colors.bankSoft, borderRadius: radius.md, padding: 12 },
  qTitle: { fontSize: 15, fontWeight: '800', color: colors.bank, marginLeft: 6 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    padding: 12,
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionOn: { backgroundColor: colors.bank, borderColor: colors.bank },
  optTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  optSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  info: {
    flexDirection: 'row',
    backgroundColor: colors.warnSoft,
    borderRadius: radius.sm,
    padding: 10,
    marginTop: 12,
  },
  infoText: { flex: 1, color: colors.warn, fontSize: 13, marginLeft: 8, lineHeight: 18 },
  note: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  notes: { marginTop: 0, minHeight: 96, maxHeight: 220, lineHeight: 21 },
  error: { color: colors.danger, marginTop: 8, fontWeight: '600' },
});
