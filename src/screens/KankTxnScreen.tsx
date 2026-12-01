import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  addKankTxn,
  deleteKankTxn,
  getKankPerson,
  getKankTxn,
  KankDir,
  KankKind,
  KankLoanView,
  listKankPeople,
  updateKankTxn,
} from '../db/kanks';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Card, Field, Loading, Screen } from '../components/ui';
import { DateField, dayToISO } from '../components/DateField';
import { Icon } from '../components/Icon';
import { KANK_LABEL } from './KankPersonScreen';
import { colors, radius } from '../theme';
import { formatMoney, parseAmount, toInputString } from '../utils/money';
import { formatDate } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';

type Link = { loanId: string; amount: string; manual: boolean };

/** Fills the links the user did not type by hand, in the order they were picked, up to what each loan needs. */
function refill(links: Link[], total: number | null, loans: KankLoanView[]): Link[] {
  let left = (total ?? 0) - links.filter(l => l.manual).reduce((s, l) => s + (parseAmount(l.amount) ?? 0), 0);
  return links.map(l => {
    if (l.manual) return l;
    const need = loans.find(x => x.id === l.loanId)?.remaining ?? 0;
    const amt = Math.max(0, Math.min(need, left));
    left -= amt;
    return { ...l, amount: amt > 0 ? toInputString(amt) : '' };
  });
}

/** New / edit a loan ("I gave", "I took") or a payment ("Received", "Paid back"). */
export function KankTxnScreen({ route, navigation }: RootScreenProps<'KankTxn'>) {
  const p = route.params;
  const editId = 'id' in p ? p.id : undefined;
  const currency = useStore(s => s.currency);

  const [loaded, setLoaded] = useState(!editId);
  const [kind, setKind] = useState<KankKind>('id' in p ? 'loan' : p.kind);
  const [dir, setDir] = useState<KankDir>('id' in p ? 'lent' : p.dir);
  const [personId, setPersonId] = useState<string | undefined>('id' in p ? undefined : p.personId);
  const [personName, setPersonName] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState<Date | null>(new Date());
  const [due, setDue] = useState<Date | null>(null);
  const [note, setNote] = useState('');
  const [origAt, setOrigAt] = useState('');
  const [mode, setMode] = useState<'auto' | 'pick'>('id' in p || !p.loanId ? 'auto' : 'pick');
  const [links, setLinks] = useState<Link[]>(() => ('id' in p || !p.loanId ? [] : [{ loanId: p.loanId, amount: '', manual: false }]));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Editing: load the entry.
  useEffect(() => {
    if (!editId) return;
    getKankTxn(editId).then(t => {
      if (!t) return navigation.goBack();
      // Extra loans follow their payment: open that payment instead.
      if (t.extraOf) return navigation.replace('KankTxn', { id: t.extraOf });
      setKind(t.kind);
      setDir(t.dir);
      setPersonId(t.personId);
      setAmount(toInputString(t.amount));
      setDay(new Date(t.at));
      setOrigAt(t.at);
      setDue(t.dueAt ? new Date(t.dueAt) : null);
      setNote(t.note ?? '');
      if (t.allocations.length) {
        setMode('pick');
        setLinks(t.allocations.map(a => ({ loanId: a.loanId, amount: toInputString(a.amount), manual: true })));
      }
      setLoaded(true);
    });
  }, [editId, navigation]);

  const people = useLiveQuery(() => listKankPeople());
  /** What is open for this person without this entry, so a payment being edited can be re-linked. */
  const detail = useLiveQuery(() => (personId ? getKankPerson(personId, editId) : Promise.resolve(null)), [personId, editId]);
  const L = KANK_LABEL[dir];
  const isLoan = kind === 'loan';
  const parsed = parseAmount(amount);
  const sideLoans = useMemo(() => detail?.[dir].loans ?? [], [detail, dir]);
  const openLoans = sideLoans.filter(l => l.remaining > 0 || links.some(x => x.loanId === l.id));
  const sideBalance = detail?.[dir].balance ?? 0;

  // "Part paid" from a loan: suggest what is left on it.
  const preLoan = 'id' in p ? undefined : p.loanId;
  useEffect(() => {
    if (!preLoan || amount) return;
    const l = sideLoans.find(x => x.id === preLoan);
    if (l) {
      setAmount(toInputString(l.remaining));
      setLinks(cur => refill(cur, l.remaining, sideLoans));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preLoan, sideLoans]);

  useLayoutEffect(() => {
    const t = isLoan ? L.loan : L.payment;
    navigation.setOptions({ title: editId ? `Edit: ${t}` : t });
  }, [navigation, editId, isLoan, L]);

  if (!loaded) return <Loading />;

  const personLabel = detail?.person.name;
  const q = personName.trim().toLowerCase();
  const suggestions = (people ?? []).filter(x => !q || x.name.toLowerCase().includes(q)).slice(0, 8);
  const exact = (people ?? []).find(x => x.name.toLowerCase() === q);

  const linkedTotal = links.reduce((s, l) => s + (parseAmount(l.amount) ?? 0), 0);
  const unlinked = (parsed ?? 0) - linkedTotal;

  const onAmount = (t: string) => {
    setAmount(t);
    setError(null);
    if (mode === 'pick') setLinks(cur => refill(cur, parseAmount(t), sideLoans));
  };

  const toggleLoan = (l: KankLoanView) => {
    setError(null);
    const next = links.some(x => x.loanId === l.id)
      ? links.filter(x => x.loanId !== l.id)
      : [...links, { loanId: l.id, amount: '', manual: false }];
    // Picking loans before typing an amount: the amount becomes what those loans need.
    if (!parsed) {
      const sum = next.reduce((t, x) => t + (sideLoans.find(y => y.id === x.loanId)?.remaining ?? 0), 0);
      if (sum > 0) setAmount(toInputString(sum));
      setLinks(refill(next, sum, sideLoans));
    } else {
      setLinks(refill(next, parsed, sideLoans));
    }
  };

  const save = async () => {
    setError(null);
    if (!parsed) return setError('Enter an amount');
    if (!personId && !personName.trim()) return setError('Who is it? Type a name');
    if (!day) return setError('Pick a date');
    const allocations =
      !isLoan && mode === 'pick' ? links.map(l => ({ loanId: l.loanId, amount: parseAmount(l.amount) ?? 0 })).filter(a => a.amount > 0) : [];
    if (allocations.reduce((s, a) => s + a.amount, 0) > parsed) {
      return setError('The linked amounts are more than the payment');
    }
    for (const a of allocations) {
      const l = sideLoans.find(x => x.id === a.loanId);
      if (l && a.amount > l.remaining) {
        return setError(`The ${formatDate(l.at)} loan only needs ${formatMoney(l.remaining, currency)}`);
      }
    }
    setSaving(true);
    try {
      const at = editId ? keepTime(day, origAt) : dayToISO(day);
      const dueAt = isLoan && due ? new Date(due.getFullYear(), due.getMonth(), due.getDate(), 23, 59).toISOString() : null;
      if (editId) {
        await updateKankTxn(editId, { amount: parsed, at, dueAt, note, allocations });
        await dataChanged();
        navigation.goBack();
      } else {
        const r = await addKankTxn({
          personId,
          personName: personId ? undefined : exact?.name ?? personName,
          kind,
          dir,
          amount: parsed,
          at,
          dueAt,
          note,
          allocations,
        });
        await dataChanged();
        if (personId) navigation.goBack();
        else navigation.replace('KankPerson', { id: r.personId });
      }
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!editId) return;
    Alert.alert(
      'Delete this entry?',
      isLoan
        ? 'Payments linked to this loan stay, and pay the oldest other loans instead.'
        : 'The amount it paid goes back to what is owed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteKankTxn(editId);
            await dataChanged();
            navigation.goBack();
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <Card>
        {/* Who */}
        {personId ? (
          <View style={s.who}>
            <Icon name="users" size={16} color={colors.sub} />
            <Text style={s.whoText}>{personLabel ?? '…'}</Text>
            {!isLoan && !editId ? (
              <Text style={s.whoSub}>
                {L.side.toLowerCase()} {formatMoney(Math.max(0, sideBalance), currency)}
              </Text>
            ) : null}
          </View>
        ) : (
          <>
            <Field
              label={dir === 'lent' ? 'Who borrowed from you?' : 'Who did you borrow from?'}
              value={personName}
              onChangeText={t => {
                setPersonName(t);
                setError(null);
              }}
              placeholder="Name"
              autoFocus
            />
            {suggestions.length ? (
              <View style={s.suggest}>
                {suggestions.map(x => {
                  const on = exact?.id === x.id;
                  return (
                    <Pressable
                      key={x.id}
                      onPress={() => setPersonName(x.name)}
                      style={[s.sugChip, on && { backgroundColor: colors.purple, borderColor: colors.purple }]}>
                      <Text style={[s.sugText, on && { color: '#FFFFFF' }]}>{x.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {q && !exact ? <Text style={s.hint}>"{personName.trim()}" will be added as a new person.</Text> : null}
          </>
        )}

        {/* Gave / took switch for a new loan */}
        {isLoan && !editId ? (
          <View style={s.seg}>
            {(['lent', 'borrowed'] as const).map(k => (
              <Pressable
                key={k}
                onPress={() => setDir(k)}
                style={[s.segBtn, dir === k && { backgroundColor: KANK_LABEL[k].color }]}>
                <Text style={[s.segText, dir === k && { color: '#FFFFFF' }]}>
                  {k === 'lent' ? 'I gave (to get back)' : 'I took (to give back)'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Text style={s.label}>Amount ({currency})</Text>
        <TextInput
          value={amount}
          onChangeText={onAmount}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={colors.faint}
          style={[s.amount, { color: L.color }]}
          autoFocus={!!personId && !editId && !preLoan}
        />

        <DateField label={isLoan ? 'Date given / taken' : 'Date paid'} value={day} onChange={setDay} accent={L.color} />
        {isLoan ? (
          <DateField label="Pay back by (optional)" value={due} onChange={setDue} optional placeholder="No due date" accent={L.color} />
        ) : null}
        <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder={isLoan ? 'e.g. for rent' : 'e.g. cash, bank transfer'} />
        {!isLoan && detail && parsed && parsed > Math.max(0, sideBalance) ? (
          <View style={s.extraNote}>
            <Icon name="info" size={15} color={colors.warn} />
            <Text style={s.extraNoteText}>
              {editId ? 'This payment was ' : ''}
              {formatMoney(parsed - Math.max(0, sideBalance), currency)} more than was owed. The extra is added to{' '}
              {KANK_LABEL[dir === 'lent' ? 'borrowed' : 'lent'].side}.
            </Text>
          </View>
        ) : null}
      </Card>

      {/* Which loans a payment pays */}
      {!isLoan && personId ? (
        <Card>
          <Text style={s.cardTitle}>Which loans does this pay?</Text>
          <View style={s.seg}>
            <Pressable
              onPress={() => {
                setMode('auto');
                setLinks([]);
              }}
              style={[s.segBtn, mode === 'auto' && { backgroundColor: L.color }]}>
              <Text style={[s.segText, mode === 'auto' && { color: '#FFFFFF' }]}>Oldest first</Text>
            </Pressable>
            <Pressable onPress={() => setMode('pick')} style={[s.segBtn, mode === 'pick' && { backgroundColor: L.color }]}>
              <Text style={[s.segText, mode === 'pick' && { color: '#FFFFFF' }]}>Choose loans</Text>
            </Pressable>
          </View>
          {mode === 'auto' ? (
            <Text style={s.hint}>
              Just takes it off the total. It pays the oldest open loans first
              {openLoans.length ? ` (starting with ${formatDate(openLoans[0].at)})` : ''}.
            </Text>
          ) : openLoans.length === 0 ? (
            <Text style={s.hint}>No open loans to link. It is added to {KANK_LABEL[dir === 'lent' ? 'borrowed' : 'lent'].side} as extra.</Text>
          ) : (
            <>
              {openLoans.map(l => {
                const link = links.find(x => x.loanId === l.id);
                return (
                  <Pressable key={l.id} onPress={() => toggleLoan(l)} style={[s.pick, link && { borderColor: L.color, backgroundColor: L.soft }]}>
                    <Icon name={link ? 'circle-check' : 'circle'} size={22} color={link ? L.color : colors.faint} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={s.pickTitle}>
                        {formatDate(l.at)}  ·  {formatMoney(l.amount, currency)}
                      </Text>
                      <Text style={s.pickSub} numberOfLines={1}>
                        {formatMoney(l.remaining, currency)} left
                        {l.extraOf ? '  ·  extra from a payment' : l.note ? `  ·  ${l.note}` : ''}
                      </Text>
                    </View>
                    {link ? (
                      <TextInput
                        value={link.amount}
                        onChangeText={t => {
                          setError(null);
                          setLinks(cur =>
                            refill(
                              cur.map(x => (x.loanId === l.id ? { ...x, amount: t, manual: true } : x)),
                              parsed,
                              sideLoans,
                            ),
                          );
                        }}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={colors.faint}
                        style={[s.pickInput, { borderColor: L.color }]}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
              <Text style={s.hint}>
                Linked {formatMoney(linkedTotal, currency)}
                {parsed ? ` of ${formatMoney(parsed, currency)}` : ''}.
                {unlinked > 0 ? ` The other ${formatMoney(unlinked, currency)} pays the oldest open loans.` : ''}
              </Text>
            </>
          )}
          {parsed && !editId && parsed > Math.max(0, sideBalance) ? (
            <Text style={[s.hint, { color: colors.warn }]}>
              This is {formatMoney(parsed - Math.max(0, sideBalance), currency)} more than what is owed. It will show as paid extra.
            </Text>
          ) : null}
        </Card>
      ) : null}

      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title="Save" icon="check" color={L.color} onPress={save} loading={saving} disabled={!parsed} />
      {editId ? <Button title="Delete entry" icon="trash" kind="danger" onPress={remove} style={{ marginTop: 10 }} /> : null}
    </Screen>
  );
}

function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Editing without changing the day keeps the original time. */
function keepTime(day: Date, originalISO: string): string {
  if (!originalISO) return dayToISO(day);
  const o = new Date(originalISO);
  if (!isSameDay(o, day)) return dayToISO(day);
  return originalISO;
}

const s = StyleSheet.create({
  extraNote: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.warnSoft, borderRadius: radius.sm, padding: 10, marginTop: 4 },
  extraNoteText: { flex: 1, marginLeft: 8, fontSize: 13, color: colors.text },
  who: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  whoText: { fontSize: 17, fontWeight: '800', color: colors.text, marginLeft: 8 },
  whoSub: { fontSize: 13, color: colors.sub, marginLeft: 8 },
  suggest: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -4, marginBottom: 8 },
  sugChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 6,
    marginBottom: 6,
    backgroundColor: colors.card,
  },
  sugText: { fontSize: 13, fontWeight: '700', color: colors.text },
  seg: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.pill, padding: 4, marginBottom: 14 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: radius.pill, alignItems: 'center' },
  segText: { fontSize: 13, fontWeight: '800', color: colors.sub },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  amount: {
    fontSize: 32,
    fontWeight: '900',
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
    paddingVertical: 6,
    marginBottom: 16,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 10 },
  hint: { fontSize: 13, color: colors.sub, lineHeight: 19, marginTop: 4 },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
  },
  pickTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  pickSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  pickInput: {
    width: 90,
    borderWidth: 1.5,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'right',
    backgroundColor: colors.card,
  },
  error: { color: colors.danger, marginBottom: 10, textAlign: 'center', fontWeight: '600' },
});
