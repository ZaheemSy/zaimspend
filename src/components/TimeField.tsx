import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { colors, radius, space } from '../theme';
import { Icon } from './Icon';
import { pad2 } from '../utils/date';
import { formatAlarmTime } from '../db/reminders';

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const QUICK = ['09:00', '12:00', '18:00', '21:00'];

const split = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return { h12: h % 12 === 0 ? 12 : h % 12, m, pm: h >= 12 };
};
const join = (h12: number, m: number, pm: boolean) => `${pad2((h12 % 12) + (pm ? 12 : 0))}:${pad2(m)}`;

/** Alarm time 'HH:MM' with quick times and a pop-up: hour, minute (5-minute steps), AM / PM. */
export function TimeField({
  label,
  value,
  onChange,
  accent = colors.primary,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  accent?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => split(value));

  const show = () => {
    const d = split(value);
    // A time not on the 5-minute grid (none is made by the app) rounds down so a minute is picked.
    setDraft({ ...d, m: d.m - (d.m % 5) });
    setOpen(true);
  };

  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>
        <Pressable onPress={show} style={s.box} accessibilityLabel={`${label}: ${formatAlarmTime(value)}`}>
          <Icon name="alarm-clock" size={17} color={accent} />
          <Text style={s.value}>{formatAlarmTime(value)}</Text>
          <Icon name="chevron-down" size={16} color={colors.sub} />
        </Pressable>
      </View>
      <View style={[s.row, { marginTop: 8, flexWrap: 'wrap' }]}>
        {QUICK.map(q => {
          const on = q === value;
          return (
            <Pressable key={q} onPress={() => onChange(q)} style={[s.quick, on && { backgroundColor: accent, borderColor: accent }]}>
              <Text style={[s.quickText, on && { color: '#FFFFFF' }]}>{formatAlarmTime(q)}</Text>
            </Pressable>
          );
        })}
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <Text style={s.big}>{formatAlarmTime(join(draft.h12, draft.m, draft.pm))}</Text>

            <Text style={s.part}>Hour</Text>
            <View style={s.grid}>
              {HOURS.map(h => (
                <Cell key={h} text={String(h)} on={draft.h12 === h} accent={accent} onPress={() => setDraft(d => ({ ...d, h12: h }))} />
              ))}
            </View>

            <Text style={s.part}>Minute</Text>
            <View style={s.grid}>
              {MINUTES.map(m => (
                <Cell key={m} text={pad2(m)} on={draft.m === m} accent={accent} onPress={() => setDraft(d => ({ ...d, m }))} />
              ))}
            </View>

            <View style={[s.row, { marginTop: 12 }]}>
              {[false, true].map(pm => (
                <Pressable
                  key={String(pm)}
                  onPress={() => setDraft(d => ({ ...d, pm }))}
                  style={[s.ampm, draft.pm === pm && { backgroundColor: accent, borderColor: accent }]}>
                  <Text style={[s.ampmText, draft.pm === pm && { color: '#FFFFFF' }]}>{pm ? 'PM' : 'AM'}</Text>
                </Pressable>
              ))}
            </View>

            <View style={[s.row, { marginTop: 18, justifyContent: 'flex-end' }]}>
              <Pressable onPress={() => setOpen(false)} hitSlop={8} style={s.action}>
                <Text style={[s.actionText, { color: colors.sub }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  onChange(join(draft.h12, draft.m, draft.pm));
                  setOpen(false);
                }}
                hitSlop={8}
                style={[s.action, { backgroundColor: accent }]}>
                <Text style={[s.actionText, { color: '#FFFFFF' }]}>Set</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Cell({ text, on, accent, onPress }: { text: string; on: boolean; accent: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.cellWrap}>
      <View style={[s.cell, on && { backgroundColor: accent }]}>
        <Text style={[s.cellText, on && { color: '#FFFFFF' }]}>{text}</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center' },
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFDFB',
  },
  value: { flex: 1, fontSize: 16, color: colors.text, fontWeight: '700', marginLeft: 8 },
  quick: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginRight: 8,
    marginBottom: 6,
  },
  quickText: { fontSize: 13, fontWeight: '700', color: colors.text },
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16 },
  big: { fontSize: 30, fontWeight: '900', color: colors.text, textAlign: 'center', marginBottom: 6 },
  part: { fontSize: 13, fontWeight: '700', color: colors.sub, marginTop: 10, marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cellWrap: { width: '16.66%', padding: 3 },
  cell: { height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  cellText: { fontSize: 15, fontWeight: '700', color: colors.text },
  ampm: {
    flex: 1,
    height: 42,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 4,
  },
  ampmText: { fontSize: 15, fontWeight: '800', color: colors.text },
  action: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill, marginLeft: 8 },
  actionText: { fontSize: 15, fontWeight: '800' },
});
