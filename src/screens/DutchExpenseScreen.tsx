import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { addExpense, deleteExpense, getExpense, getGroup, updateExpense } from '../db/dutch';
import {
  evenPercents,
  cleanCovers,
  groupSplitInputs,
  moneyMode,
  sharesFromCovers,
  PercentRow,
  percentRowsFromValues,
  resolvePercents,
  splitAmounts,
  splitProblem,
  SplitInput,
  SplitMode,
} from '../dutch/calc';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Field, Loading, Screen } from '../components/ui';
import { DateField } from '../components/DateField';
import { SlidingTabs } from '../components/SlidingTabs';
import { DutchSplitEditor } from '../components/DutchSplitEditor';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { parseAmount, toInputString, currencySign } from '../utils/money';
import type { RootScreenProps } from '../navigation/types';

const MODE: Record<SplitMode, string> = { equal: 'Equal', percent: 'Percentage', shares: 'Shares' };

/**
 * Add or edit one Go Dutch expense: amount, title, date, paid by. It follows the group split (everyone shares it);
 * "Not everyone" gives it its own split: tick who shares it and how (Equal / Percentage / Shares).
 */
export function DutchExpenseScreen({ navigation, route }: RootScreenProps<'DutchExpense'>) {
  const { groupId, id } = route.params;
  const currency = useStore(s => s.currency);
  const group = useLiveQuery(() => getGroup(groupId), [groupId]);
  const [ready, setReady] = useState(!id);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<Date | null>(new Date());
  const [paidBy, setPaidBy] = useState<string | null>(null);
  /** "Not everyone": its own split instead of the group split. */
  const [own, setOwn] = useState(false);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [pctRows, setPctRows] = useState<PercentRow[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit expense' : 'Add expense' });
  }, [navigation, id]);

  // New expense: paid by Me, everyone ticked (used only with "Not everyone").
  useEffect(() => {
    if (id || !group || paidBy) return;
    setPaidBy(group.members.find(m => m.isMe)?.id ?? group.members[0]?.id ?? null);
    setTicked(new Set(group.members.map(m => m.id)));
    setPctRows(group.members.map(m => ({ memberId: m.id, fixed: null, seq: null })));
  }, [id, group, paidBy]);

  useEffect(() => {
    if (!id || !group || ready) return;
    getExpense(id).then(e => {
      if (!e) return;
      setAmount(toInputString(e.amount));
      setTitle(e.title);
      setDate(new Date(e.at));
      setPaidBy(e.paidBy);
      setOwn(!e.useGroup);
      if (e.useGroup) {
        setTicked(new Set(group.members.map(m => m.id)));
        setPctRows(group.members.map(m => ({ memberId: m.id, fixed: null, seq: null })));
      } else {
        setMode(e.mode);
        const inOrder = group.members.map(m => e.splits.find(x => x.memberId === m.id)).filter(Boolean) as typeof e.splits;
        setTicked(new Set(inOrder.map(x => x.memberId)));
        setPctRows(
          e.mode === 'percent'
            ? percentRowsFromValues(inOrder.map(x => ({ memberId: x.memberId, value: x.value })))
            : inOrder.map(x => ({ memberId: x.memberId, fixed: null, seq: null })),
        );
        if (e.mode === 'shares') setCovers(Object.fromEntries(inOrder.filter(x => x.coveredBy).map(x => [x.memberId, x.coveredBy!])));
      }
      setReady(true);
    });
  }, [id, group, ready]);

  const parsed = parseAmount(amount) ?? 0;
  const members = useMemo(() => group?.members ?? [], [group]);

  // What goes to the calculation.
  const inputs: SplitInput[] = useMemo(() => {
    if (!own) {
      return groupSplitInputs(
        group?.splitMode ?? 'equal',
        members.map(m => ({ memberId: m.id, pct: m.pct, pctSeq: m.pctSeq, coveredBy: m.coveredBy })),
      );
    }
    const pct = resolvePercents(pctRows);
    const ids = members.filter(m => ticked.has(m.id)).map(m => m.id);
    const cov = cleanCovers(ids, covers);
    const sh = sharesFromCovers(ids, cov);
    return ids.map(mid =>
      mode === 'equal'
        ? { memberId: mid }
        : mode === 'percent'
        ? { memberId: mid, value: pct.get(mid) ?? 0 }
        : { memberId: mid, value: sh.get(mid) ?? 1, coveredBy: cov[mid] ?? null },
    );
  }, [own, group, members, ticked, mode, pctRows, covers]);
  const useMode: SplitMode = moneyMode(
    own ? mode : group?.splitMode ?? 'equal',
    own ? pctRows.filter(r => r.fixed != null).length : members.filter(m => m.pct != null).length,
  );

  const problem =
    splitProblem(parsed, useMode, inputs) ?? (!title.trim() ? 'Give it a title' : !paidBy ? 'Pick who paid' : null);
  const parts = parsed > 0 && paidBy && !splitProblem(parsed, useMode, inputs) ? splitAmounts(parsed, useMode, inputs, paidBy) : null;

  if (!group || !ready) return <Loading />;

  const toggle = (mid: string) => {
    const n = new Set(ticked);
    if (n.has(mid)) n.delete(mid);
    else n.add(mid);
    setTicked(n);
    // Percent boxes: keep the ticked people's boxes, new ones start automatic.
    setPctRows(
      members
        .filter(m => n.has(m.id))
        .map(m => pctRows.find(r => r.memberId === m.id) ?? { memberId: m.id, fixed: null, seq: null }),
    );
    setError(null);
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
        at: (date ?? new Date()).toISOString(),
        useGroup: !own,
        mode: useMode,
        members: useMode === 'equal' ? inputs.map(i => ({ memberId: i.memberId })) : inputs,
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
        <Text style={s.currency}>{currencySign(currency)}</Text>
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

      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Snacks, Restaurant, Petrol" style={{ marginTop: 0 }} />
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

      <View style={s.ownRow}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={s.ownTitle}>Not everyone</Text>
          <Text style={s.ownSub}>
            {own ? 'This one has its own split.' : `Uses the group split: ${MODE[group.splitMode]}, everyone.`}
          </Text>
        </View>
        <Switch
          value={own}
          onValueChange={v => {
            setOwn(v);
            setError(null);
          }}
          trackColor={{ true: colors.pink, false: colors.border }}
          thumbColor="#FFFFFF"
        />
      </View>

      {own ? (
        <>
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
              ? 'Type a percent for anyone. The others share what is left.'
              : 'Everyone has 1 share. Tap Change when someone pays for others: tick whose share.'}
          </Text>
          {mode === 'percent' && pctRows.some(r => r.fixed != null) ? (
            <Pressable onPress={() => setPctRows(evenPercents(pctRows))} style={s.evenBtn}>
              <Icon name="equal" size={14} color={colors.pink} />
              <Text style={s.evenText}>Even split</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}

      <DutchSplitEditor
        mode={own ? mode : 'equal'}
        people={members.map(m => ({ id: m.id, name: m.name }))}
        pctRows={pctRows}
        onPctRows={rows => {
          setPctRows(rows);
          setError(null);
        }}
        covers={covers}
        onCovers={v => {
          setCovers(v);
          setError(null);
        }}
        parts={parts}
        currency={currency}
        ticked={own ? ticked : undefined}
        onToggle={own ? toggle : undefined}
      />
      {!own ? (
        <Pressable onPress={() => navigation.navigate('DutchSplit', { groupId })} style={s.groupLink}>
          <Icon name="settings" size={14} color={colors.pink} />
          <Text style={s.evenText}>Change group split</Text>
        </Pressable>
      ) : null}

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
  ownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.pinkSoft,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 8,
    marginBottom: 12,
  },
  ownTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  ownSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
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
  groupLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingVertical: 4 },
  evenText: { fontSize: 13, fontWeight: '800', color: colors.pink },
  error: { color: colors.danger, fontWeight: '700', marginTop: 10 },
});
