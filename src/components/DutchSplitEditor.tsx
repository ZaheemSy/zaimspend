import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Text } from './AppText';
import { cleanCovers, formatPercent, parsePercent, PercentRow, resolvePercents, setPercent, SplitMode } from '../dutch/calc';
import { Icon } from './Icon';
import { colors, radius } from '../theme';
import { formatMoney } from '../utils/money';

export interface SplitPerson {
  id: string;
  name: string;
}

interface Props {
  mode: SplitMode;
  people: SplitPerson[];
  /** Percentage: one row per person sharing (ticked), in the same order as `people`. */
  pctRows: PercentRow[];
  onPctRows: (rows: PercentRow[]) => void;
  /** Shares: person -> who pays their share. Everyone has 1 share; paying for others adds one per person. */
  covers: Record<string, string | null>;
  onCovers: (v: Record<string, string>) => void;
  /** Each person's money part, when it can be worked out. */
  parts?: Map<string, number> | null;
  currency: string;
  /** Tick boxes ("Not everyone"); without them everyone shares. */
  ticked?: Set<string>;
  onToggle?: (id: string) => void;
}

/**
 * One row per person with their part. Percentage boxes balance themselves: a box you typed keeps its value (bold),
 * the others share what is left evenly; typing in the last automatic box turns the box typed first back to automatic.
 * Shares: − / + per person; more than 1 share asks "Whose share is X paying?" (pick that many people, minus one);
 * the people picked are struck out and pay 0.
 */
export function DutchSplitEditor({ mode, people, pctRows, onPctRows, covers, onCovers, parts, currency, ticked, onToggle }: Props) {
  /** The box being typed in, with its raw text (e.g. "33." while typing). */
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  /** "Whose share?" pop-up: for whom, how many to pick, who is picked. */
  const [picker, setPicker] = useState<{ payer: string; picked: string[] } | null>(null);
  const pct = resolvePercents(pctRows);
  const inSplit = people.filter(p => !ticked || ticked.has(p.id));
  const cov = cleanCovers(
    inSplit.map(p => p.id),
    covers,
  );
  const coveredByP = (pid: string) => inSplit.filter(x => cov[x.id] === pid).map(x => x.id);
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? '?';
  const applyCovers = (pid: string, picked: string[]) => {
    const next: Record<string, string> = {};
    for (const [who, by] of Object.entries(cov)) if (by !== pid) next[who] = by;
    for (const who of picked) next[who] = pid;
    onCovers(next);
  };
  const openPicker = (pid: string) => setPicker({ payer: pid, picked: coveredByP(pid) });
  const typed = new Set(pctRows.filter(r => r.fixed != null).map(r => r.memberId));

  const typePercent = (id: string, raw: string) => {
    const text = raw.replace(/[^0-9.,]/g, '');
    if (!text.trim()) {
      setEditing({ id, text });
      return onPctRows(setPercent(pctRows, id, null));
    }
    const v = parsePercent(text);
    if (v == null) return setEditing({ id, text: editing?.text ?? text });
    const next = setPercent(pctRows, id, v);
    const got = next.find(r => r.memberId === id)?.fixed;
    // Capped (total would pass 100): show what it was capped to.
    setEditing({ id, text: got != null && got !== v ? formatPercent(got) : text });
    onPctRows(next);
  };

  return (
    <View>
      {people.map(p => {
        const on = !ticked || ticked.has(p.id);
        const part = parts?.get(p.id);
        const isTyped = typed.has(p.id);
        return (
          <View key={p.id} style={[s.member, !on && { opacity: 0.55 }]}>
            {onToggle ? (
              <Pressable onPress={() => onToggle(p.id)} style={s.left} hitSlop={6} accessibilityLabel={`${on ? 'Untick' : 'Tick'} ${p.name}`}>
                <View style={[s.box, on && s.boxOn]}>{on ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}</View>
                <Text style={[s.name, on && mode === 'shares' && cov[p.id] ? s.struck : null]} numberOfLines={1}>
                  {p.name}
                </Text>
              </Pressable>
            ) : (
              <View style={s.left}>
                <Text style={[s.name, mode === 'shares' && cov[p.id] ? s.struck : null]} numberOfLines={1}>
                  {p.name}
                </Text>
              </View>
            )}
            {on && mode === 'percent' ? (
              <View style={[s.valueBox, isTyped && s.valueBoxTyped]}>
                <TextInput
                  value={editing?.id === p.id ? editing.text : formatPercent(pct.get(p.id) ?? 0)}
                  onChangeText={t => typePercent(p.id, t)}
                  onFocus={() => setEditing({ id: p.id, text: formatPercent(pct.get(p.id) ?? 0) })}
                  onBlur={() => setEditing(null)}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  style={[s.valueInput, isTyped ? s.valueTyped : s.valueAuto]}
                />
                <Text style={s.unit}>%</Text>
              </View>
            ) : null}
            {on && mode === 'shares' && cov[p.id] ? (
              <Pressable
                onPress={() => applyCovers(cov[p.id], coveredByP(cov[p.id]).filter(x => x !== p.id))}
                style={s.paidBy}
                hitSlop={6}
                accessibilityLabel={`${nameOf(cov[p.id])} stops paying ${p.name}'s share`}>
                <Text style={s.paidByText} numberOfLines={1}>
                  paid by {nameOf(cov[p.id])}
                </Text>
                <Icon name="x" size={14} color={colors.sub} />
              </Pressable>
            ) : null}
            {on && mode === 'shares' && !cov[p.id] ? (
              <View style={s.sharesBox}>
                <Text style={s.stepValue}>{1 + coveredByP(p.id).length}</Text>
                <Pressable onPress={() => openPicker(p.id)} hitSlop={6} style={s.changeBtn} accessibilityLabel={`Change ${p.name}'s shares`}>
                  <Text style={s.changeText}>Change</Text>
                </Pressable>
              </View>
            ) : null}
            <Text style={s.part} numberOfLines={1}>
              {on && part != null ? formatMoney(part, currency) : '–'}
            </Text>
          </View>
        );
      })}
      {picker ? (
        <WhoseShare
          payerName={nameOf(picker.payer)}
          picked={picker.picked}
          options={inSplit
            .filter(x => x.id !== picker.payer)
            .map(x => ({
              id: x.id,
              name: x.name,
              blocked:
                cov[x.id] && cov[x.id] !== picker.payer
                  ? `paid by ${nameOf(cov[x.id])}`
                  : coveredByP(x.id).length
                  ? 'pays for others'
                  : null,
            }))}
          onCancel={() => setPicker(null)}
          onDone={picked => {
            applyCovers(picker.payer, picked);
            setPicker(null);
          }}
        />
      ) : null}
    </View>
  );
}

/** "Whose share is Me paying?": tick any number of people; shares = 1 + ticked (shown top right). */
function WhoseShare({
  payerName,
  picked: start,
  options,
  onCancel,
  onDone,
}: {
  payerName: string;
  picked: string[];
  options: { id: string; name: string; blocked: string | null }[];
  onCancel: () => void;
  onDone: (picked: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>(start);
  const tap = (id: string) => setPicked(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]));
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={s.overlay} onPress={onCancel}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.sheetHead}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={s.sheetTitle}>Whose share {payerName === 'Me' ? 'are you' : `is ${payerName}`} paying?</Text>
              <Text style={s.sheetSub}>Tick everyone {payerName === 'Me' ? 'you pay' : `${payerName} pays`} for. None = only their own share.</Text>
            </View>
            <View style={s.countBadge}>
              <Text style={s.countNum}>{1 + picked.length}</Text>
              <Text style={s.countLabel}>{picked.length ? 'shares' : 'share'}</Text>
            </View>
          </View>
          <ScrollView style={{ maxHeight: 380 }}>
            {options.map(o => {
              const on = picked.includes(o.id);
              const off = !!o.blocked && !on;
              return (
                <Pressable key={o.id} onPress={() => !off && tap(o.id)} disabled={off} style={[s.pickRow, off && { opacity: 0.45 }]}>
                  <View style={[s.box, on && s.boxOn]}>{on ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}</View>
                  <Text style={[s.name, on && s.struck]} numberOfLines={1}>
                    {o.name}
                  </Text>
                  {o.blocked ? <Text style={s.blocked}>{o.blocked}</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={s.sheetButtons}>
            <Pressable onPress={onCancel} style={[s.sheetBtn, { backgroundColor: colors.bg }]}>
              <Text style={[s.sheetBtnText, { color: colors.text }]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => onDone(picked)} style={[s.sheetBtn, { backgroundColor: colors.pink }]}>
              <Text style={s.sheetBtnText}>OK</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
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
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: 8 },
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
  name: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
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
  valueBoxTyped: { borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  valueInput: { width: 58, fontSize: 15, paddingVertical: 6, textAlign: 'right' },
  valueTyped: { fontWeight: '900', color: colors.text },
  valueAuto: { fontWeight: '500', color: colors.sub },
  unit: { fontSize: 13, color: colors.sub, marginLeft: 4 },
  struck: { textDecorationLine: 'line-through', color: colors.faint },
  paidBy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 10,
    maxWidth: 150,
  },
  paidByText: { fontSize: 12, fontWeight: '700', color: colors.sub, flexShrink: 1 },
  sharesBox: { flexDirection: 'row', alignItems: 'center', marginRight: 10, gap: 8 },
  changeBtn: { backgroundColor: colors.pinkSoft, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  changeText: { fontSize: 13, fontWeight: '800', color: colors.pink },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
  countBadge: { backgroundColor: colors.pinkSoft, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 6, alignItems: 'center' },
  countNum: { fontSize: 22, fontWeight: '900', color: colors.pink },
  countLabel: { fontSize: 11, fontWeight: '700', color: colors.pink },
  stepValue: { minWidth: 22, textAlign: 'center', fontSize: 15, fontWeight: '900', color: colors.text },
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', paddingTop: 40 },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 16,
    paddingBottom: 28,
  },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: colors.text },
  sheetSub: { fontSize: 13, color: colors.sub, marginTop: 4 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  blocked: { fontSize: 12, color: colors.sub, marginLeft: 8 },
  sheetButtons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  sheetBtn: { flex: 1, borderRadius: radius.md, paddingVertical: 13, alignItems: 'center' },
  sheetBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  part: { minWidth: 92, textAlign: 'right', fontSize: 14, fontWeight: '800', color: colors.text },
});
