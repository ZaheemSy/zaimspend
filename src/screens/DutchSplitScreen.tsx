import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '../components/AppText';
import { getGroup, setGroupSplit } from '../db/dutch';
import { evenPercents, groupSplitInputs, moneyMode, PercentRow, splitAmounts, SplitMode } from '../dutch/calc';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Loading, Screen } from '../components/ui';
import { SlidingTabs } from '../components/SlidingTabs';
import { DutchSplitEditor, SplitPerson } from '../components/DutchSplitEditor';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/**
 * How a group shares its costs: Equal / Percentage / Shares for everyone. Every expense that follows the group split
 * (all but the "Not everyone" ones) is worked out again with it. Parts are shown on the group's total so far.
 */
export function DutchSplitScreen({ navigation, route }: RootScreenProps<'DutchSplit'>) {
  const { groupId } = route.params;
  const currency = useStore(s => s.currency);
  const [people, setPeople] = useState<SplitPerson[] | null>(null);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [pctRows, setPctRows] = useState<PercentRow[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getGroup(groupId).then(g => {
      if (!g) return;
      setPeople(g.members.map(m => ({ id: m.id, name: m.name })));
      setTotal(g.expenses.filter(e => e.useGroup).reduce((s, e) => s + e.amount, 0));
      setMode(g.splitMode);
      setPctRows(g.members.map(m => ({ memberId: m.id, fixed: m.pct, seq: m.pct == null ? null : m.pctSeq })));
      setCovers(Object.fromEntries(g.members.filter(m => m.coveredBy).map(m => [m.id, m.coveredBy!])));
    });
  }, [groupId]);

  const members = useMemo(
    () =>
      pctRows.map(r => ({
        memberId: r.memberId,
        pct: r.fixed,
        pctSeq: r.seq,
        coveredBy: covers[r.memberId] ?? null,
      })),
    [pctRows, covers],
  );
  const me = people?.[0]?.id ?? '';
  const parts = total > 0 ? splitAmounts(total, moneyMode(mode, members.filter(m => m.pct != null).length), groupSplitInputs(mode, members), me) : null;

  if (!people) return <Loading />;

  const save = async () => {
    setSaving(true);
    try {
      await setGroupSplit(groupId, mode, members);
      await dataChanged();
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Text style={s.intro}>
        How this group shares its costs. Every expense uses this, except the ones marked "Not everyone". Change it any
        time: Settle up is worked out again.
      </Text>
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
          ? 'Everyone pays the same.'
          : mode === 'percent'
          ? 'Type a percent for anyone. The others share what is left. Clear a box to make it automatic again.'
          : 'Everyone has 1 share. Tap Change when someone pays for others: tick whose share, and they pay 0.'}
      </Text>
      {mode === 'percent' && pctRows.some(r => r.fixed != null) ? (
        <Pressable onPress={() => setPctRows(evenPercents(pctRows))} style={s.evenBtn}>
          <Icon name="equal" size={14} color={colors.pink} />
          <Text style={s.evenText}>Even split</Text>
        </Pressable>
      ) : null}

      <DutchSplitEditor
        mode={mode}
        people={people}
        pctRows={pctRows}
        onPctRows={setPctRows}
        covers={covers}
        onCovers={v => {
          setCovers(v);
          setError(null);
        }}
        parts={parts}
        currency={currency}
      />
      <Text style={s.hint}>{total > 0 ? 'Amounts = each part of the group expenses so far.' : 'Amounts show once expenses are added.'}</Text>

      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title="Save split" icon="check" color={colors.pink} onPress={save} loading={saving} style={{ marginTop: 14 }} />
    </Screen>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 14, color: colors.text, marginBottom: 12, lineHeight: 20 },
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
  error: { color: colors.danger, fontWeight: '700', marginTop: 10 },
});
