import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Text } from './AppText';
import { Chip } from './ui';
import { DateField } from './DateField';
import { colors, radius, shadow } from '../theme';

export type PeriodPreset = 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'all' | 'custom';

export interface PeriodValue {
  preset: PeriodPreset;
  from: Date | null;
  to: Date | null;
}

const PRESETS: { k: PeriodPreset; label: string }[] = [
  { k: 'thisMonth', label: 'This month' },
  { k: 'lastMonth', label: 'Last month' },
  { k: 'thisYear', label: 'This year' },
  { k: 'lastYear', label: 'Last year' },
  { k: 'all', label: 'All time' },
  { k: 'custom', label: 'Custom' },
];

/** ISO range for a period: `from` inclusive, `to` exclusive (start of the day after the last day). */
export function periodRange(p: PeriodValue, now = new Date()): { from: string | null; to: string | null } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const iso = (d: Date) => d.toISOString();
  switch (p.preset) {
    case 'thisMonth':
      return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 1)) };
    case 'lastMonth':
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 1)) };
    case 'thisYear':
      return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y + 1, 0, 1)) };
    case 'lastYear':
      return { from: iso(new Date(y - 1, 0, 1)), to: iso(new Date(y, 0, 1)) };
    case 'custom': {
      const f = p.from ? new Date(p.from.getFullYear(), p.from.getMonth(), p.from.getDate()) : null;
      const t = p.to ? new Date(p.to.getFullYear(), p.to.getMonth(), p.to.getDate() + 1) : null;
      return { from: f ? iso(f) : null, to: t ? iso(t) : null };
    }
    default:
      return { from: null, to: null };
  }
}

export function PeriodPicker({ value, onChange }: { value: PeriodValue; onChange: (v: PeriodValue) => void }) {
  return (
    <View>
      <View style={s.wrap}>
        {PRESETS.map(p => (
          <Chip key={p.k} label={p.label} selected={value.preset === p.k} onPress={() => onChange({ ...value, preset: p.k })} />
        ))}
      </View>
      {value.preset === 'custom' ? (
        <View style={{ marginTop: 6 }}>
          <DateField label="From" value={value.from} onChange={d => onChange({ ...value, from: d })} optional placeholder="Start" />
          <DateField label="To" value={value.to} onChange={d => onChange({ ...value, to: d })} optional placeholder="Today" />
        </View>
      ) : null}
    </View>
  );
}

/** Chips where any number can be picked. Nothing picked = "All". */
export function MultiChips({
  items,
  value,
  onChange,
  allLabel = 'All',
}: {
  items: { id: string; label: string; color?: string; icon?: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  allLabel?: string;
}) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <View style={s.wrap}>
      <Chip label={allLabel} selected={value.length === 0} onPress={() => onChange([])} color={colors.sub} />
      {items.map(i => (
        <Chip key={i.id} label={i.label} icon={i.icon} color={i.color} selected={value.includes(i.id)} onPress={() => toggle(i.id)} />
      ))}
    </View>
  );
}

/** Chips where exactly one is picked. */
export function OneChips<K extends string>({
  items,
  value,
  onChange,
}: {
  items: { k: K; label: string; color?: string }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <View style={s.wrap}>
      {items.map(i => (
        <Chip key={i.k} label={i.label} color={i.color} selected={value === i.k} onPress={() => onChange(i.k)} />
      ))}
    </View>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.title}>{title}</Text>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      <View style={{ marginTop: 8 }}>{children}</View>
    </View>
  );
}

export function SwitchRow({ label, sub, value, onChange }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.switchRow}>
      <View style={{ flex: 1, marginRight: 10 }}>
        <Text style={s.switchLabel}>{label}</Text>
        {sub ? <Text style={s.hint}>{sub}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.border }} thumbColor="#FFFFFF" />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, marginBottom: 12, ...shadow },
  title: { fontSize: 15, fontWeight: '800', color: colors.text },
  hint: { fontSize: 12, color: colors.sub, marginTop: 3, lineHeight: 17 },
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  switchLabel: { fontSize: 14, fontWeight: '700', color: colors.text },
});
