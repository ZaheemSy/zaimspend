import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { addExpense, deleteExpense, getExpense, getGroup, updateExpense } from '../db/dutch';
import { formatPercent, parsePercent, PERCENT_FULL, splitAmounts, splitProblem, SplitInput, SplitMode } from '../dutch/calc';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Field, Loading, Screen } from '../components/ui';
import { DateField } from '../components/DateField';
import { SlidingTabs } from '../components/SlidingTabs';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { formatMoney, parseAmount, toInputString } from '../utils/money';
import type { RootScreenProps } from '../navigation/types';

/** Add or edit one Go Dutch expense: amount, title, date, paid by, who shares it and how (Equal / Percentage / Shares). */
export function DutchExpenseScreen({ navigation, route }: RootScreenProps<'DutchExpense'>) {
  const { groupId, id } = route.params;
  const currency = useStore(s => s.currency);
  const group = useLiveQuery(() => getGroup(groupId), [groupId]);
  const [ready, setReady] = useState(!id);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<Date | null>(new Date());
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  /** Text typed per member for Percentage / Shares. */
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit expense' : 'Add expense' });
  }, [navigation, id]);

  // New expense: paid by Me, shared by everyone.
  useEffect(() => {
    if (id || !group || paidBy) return;
    setPaidBy(group.members.find(m => m.isMe)?.id ?? group.members[0]?.id ?? null);
    setTicked(new Set(group.members.map(m => m.id)));
  }, [id, group, paidBy]);

  useEffect(() => {
    if (!id) return;
    getExpense(id).then(e => {
      if (!e) return;
      setAmount(toInputString(e.amount));
      setTitle(e.title);
      setDate(new Date(e.at));
      setPaidBy(e.paidBy);
      setMode(e.mode);
      setTicked(new Set(e.splits.map(x => x.memberId)));
      const v: Record<string, string> = {};
      for (const x of e.splits) {
        if (x.value != null) v[x.memberId] = e.mode === 'percent' ? formatPercent(x.value) : String(x.value);
      }
      setValues(v);
      setReady(true);
    });
  }, [id]);

  const parsed = parseAmount(amount) ?? 0;
  const members = useMemo(() => group?.members ?? [], [group]);

  // What goes to the calculation; a value that is not a number makes the split invalid.
  const { inputs, badValue } = useMemo(() => {
    let bad = false;
    const list: SplitInput[] = members
      .filter(m => ticked.has(m.id))
      .map(m => {
        if (mode === 'equal') return { memberId: m.id };
        const t = values[m.id] ?? '';
        const v = mode === 'percent' ? parsePercent(t) : /^\d*$/.test(t.trim()) ? Number(t.trim() || 0) : null;
        if (v === null) bad = true;
        return { memberId: m.id, value: v ?? 0 };
      });
    return { inputs: list, badValue: bad };
  }, [members, ticked, mode, values]);

  const problem = badValue
    ? mode === 'percent'
      ? 'Percent: use a number like 25 or 33.33'
      : 'Shares: use whole numbers'
    : splitProblem(parsed, mode, inputs) ?? (!title.trim() ? 'Give it a title' : !paidBy ? 'Pick who paid' : null);
  const parts = !problem && paidBy ? splitAmounts(parsed, mode, inputs, paidBy) : null;
  const percentSum = mode === 'percent' ? inputs.reduce((s, m) => s + (m.value ?? 0), 0) : 0;

  if (!group || !ready) return <Loading />;

  const toggle = (mid: string) =>
    setTicked(t => {
      const n = new Set(t);
      if (n.has(mid)) n.delete(mid);
      else n.add(mid);
      return n;
    });

  /** Percentage tab: fill in an even split of 100 to start from. */
  const evenPercent = () => {
    const ids = members.filter(m => ticked.has(m.id)).map(m => m.id);
    if (!ids.length) return;
    const each = Math.floor(PERCENT_FULL / ids.length);
    const v: Record<string, string> = { ...values };
    ids.forEach((mid, i) => (v[mid] = formatPercent(each + (i === 0 ? PERCENT_FULL - each * ids.length : 0))));
    setValues(v);
  };

  const save = async () => {
    if (problem || !paidBy) return setError(problem);
    setSaving(true);
    try {
      const input = {
        groupId,
        title,
        amount: parsed,
        paidBy,
        mode,
        at: (date ?? new Date()).toISOString(),
        members: inputs,
      };
      if (id) await updateExpense(id, input);
      else await addExpense(input);
      await dataChanged();
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id) return;
    Alert.alert(`Delete "${title}"?`, 'Balances are worked out again without it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteExpense(id);
          await dataChanged();
          navigation.goBack();
        },
      },
    ]);
  };

  return (
    <Screen>
      <View style={s.amountRow}>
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
          autoFocus={!id}
          selectTextOnFocus
          style={s.amount}
        />
      </View>

      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Hotel, Food, Fuel" style={{ marginTop: 0 }} />
      <DateField label="Date" value={date} onChange={setDate} accent={colors.pink} />

      <Text style={s.label}>Paid by</Text>
      <View style={s.wrap}>
        {members.map(m => {
          const on = paidBy === m.id;
          return (
            <Pressable key={m.id} onPress={() => setPaidBy(m.id)} style={[s.pill, on && s.pillOn]}>
              <Text style={[s.pillText, on && { color: '#FFFFFF' }]}>{m.name}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[s.label, { marginTop: 14 }]}>Split</Text>
      <SlidingTabs
        tabs={
          [
            { k: 'equal', label: 'Equal', icon: 'equal' },
            { k: 'percent', label: 'Percentage', icon: 'percent' },
            { k: 'shares', label: 'Shares', icon: 'chart-pie' },
          ] as const
        }
        value={mode}
        onChange={k => {
          setMode(k);
          setValues({});
          setError(null);
        }}
        activeIconColor={colors.pink}
        style={{ marginBottom: 10 }}
        textStyle={{ fontSize: 13 }}
      />
      <Text style={s.hint}>
        {mode === 'equal'
          ? 'Tick who shares it. Each pays the same.'
          : mode === 'percent'
          ? `Give each a percent. Must add up to 100 (now ${formatPercent(percentSum)}).`
          : 'Give each a number of shares, e.g. 1, 2, 3. 0 = they pay nothing for this.'}
      </Text>
      {mode === 'percent' ? (
        <Pressable onPress={evenPercent} style={s.evenBtn}>
          <Icon name="equal" size={14} color={colors.pink} />
          <Text style={s.evenText}>Fill even split</Text>
        </Pressable>
      ) : null}

      {members.map(m => {
        const on = ticked.has(m.id);
        const part = parts?.get(m.id);
        return (
          <View key={m.id} style={[s.member, !on && { opacity: 0.55 }]}>
            <Pressable onPress={() => toggle(m.id)} style={s.memberLeft} hitSlop={6} accessibilityLabel={`${on ? 'Untick' : 'Tick'} ${m.name}`}>
              <View style={[s.box, on && s.boxOn]}>{on ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}</View>
              <Text style={s.memberName} numberOfLines={1}>
                {m.name}
              </Text>
            </Pressable>
            {on && mode !== 'equal' ? (
              <View style={s.valueBox}>
                <TextInput
                  value={values[m.id] ?? ''}
                  onChangeText={t => {
                    setValues(v => ({ ...v, [m.id]: t.replace(/[^0-9.,]/g, '') }));
                    setError(null);
                  }}
                  placeholder="0"
                  placeholderTextColor={colors.faint}
                  keyboardType={mode === 'percent' ? 'decimal-pad' : 'number-pad'}
                  selectTextOnFocus
                  style={s.valueInput}
                />
                <Text style={s.valueUnit}>{mode === 'percent' ? '%' : 'sh'}</Text>
              </View>
            ) : null}
            <Text style={s.part} numberOfLines={1}>
              {on && part != null ? formatMoney(part, currency) : '–'}
            </Text>
          </View>
        );
      })}

      {error || (problem && parsed > 0) ? <Text style={s.error}>{error ?? problem}</Text> : null}
      <Button
        title={id ? 'Save' : 'Add expense'}
        icon="check"
        color={colors.pink}
        onPress={save}
        disabled={!!problem}
        loading={saving}
        style={{ marginTop: 14 }}
      />
      {id ? <Button title="Delete expense" kind="danger" icon="trash" onPress={remove} style={{ marginTop: 10 }} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  amountRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: colors.pink, paddingBottom: 4, marginBottom: 16 },
  currency: { fontSize: 22, fontWeight: '700', color: colors.sub, marginRight: 10 },
  amount: { flex: 1, fontSize: 38, fontWeight: '800', paddingVertical: 4, color: colors.pink },
  label: { fontSize: 14, fontWeight: '700', color: colors.sub, marginBottom: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  pill: {
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginRight: 8,
    marginBottom: 8,
  },
  pillOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  pillText: { fontSize: 14, fontWeight: '700', color: colors.text },
  hint: { fontSize: 13, color: colors.sub, marginBottom: 8 },
  evenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: colors.pinkSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 8,
  },
  evenText: { fontSize: 13, fontWeight: '800', color: colors.pink },
  member: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
    minHeight: 54,
  },
  memberLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: 8 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.faint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  boxOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  memberName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  valueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 8,
    marginRight: 10,
    backgroundColor: colors.bg,
  },
  valueInput: { width: 54, fontSize: 15, fontWeight: '700', color: colors.text, paddingVertical: 6, textAlign: 'right' },
  valueUnit: { fontSize: 13, color: colors.sub, marginLeft: 4 },
  part: { minWidth: 92, textAlign: 'right', fontSize: 14, fontWeight: '800', color: colors.text },
  error: { color: colors.danger, fontWeight: '700', marginTop: 10 },
});
