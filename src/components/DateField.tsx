import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { colors, radius, space } from '../theme';
import { Icon } from './Icon';
import { formatDate, startOfDay, DAY_MS } from '../utils/date';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** A picked day as an ISO time: now for today, otherwise midday of that day (keeps the order of same-day entries). */
export function dayToISO(day: Date): string {
  const d = startOfDay(day);
  if (d.getTime() === startOfDay().getTime()) return new Date().toISOString();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString();
}

/** Date with a calendar pop-up and Today / Yesterday shortcuts. `optional` dates can be cleared with the ✕. */
export function DateField({
  label,
  value,
  onChange,
  optional,
  placeholder = 'No date',
  accent = colors.primary,
  future,
}: {
  label: string;
  value: Date | null;
  onChange: (d: Date | null) => void;
  optional?: boolean;
  placeholder?: string;
  accent?: string;
  /** Shortcuts Today / Tomorrow (for due days) instead of Today / Yesterday. */
  future?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = startOfDay();
  const quick: { label: string; date: Date | null }[] = optional
    ? [
        { label: 'In 1 week', date: new Date(today.getTime() + 7 * DAY_MS) },
        { label: 'In 1 month', date: new Date(today.getFullYear(), today.getMonth() + 1, today.getDate()) },
      ]
    : future
    ? [
        { label: 'Today', date: today },
        { label: 'Tomorrow', date: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1) },
      ]
    : [
        { label: 'Today', date: today },
        { label: 'Yesterday', date: new Date(today.getTime() - DAY_MS) },
      ];
  const same = (a: Date | null, b: Date | null) =>
    a === b || (!!a && !!b && startOfDay(a).getTime() === startOfDay(b).getTime());

  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>
        <Pressable onPress={() => setOpen(true)} style={s.box}>
          <Icon name="calendar" size={17} color={value ? accent : colors.faint} />
          <Text style={[s.value, !value && { color: colors.faint }]}>{value ? formatDate(value.toISOString()) : placeholder}</Text>
          {optional && value ? (
            <Pressable onPress={() => onChange(null)} hitSlop={10} style={s.clear} accessibilityLabel="Clear date">
              <Icon name="x" size={16} color={colors.sub} />
            </Pressable>
          ) : null}
        </Pressable>
        {quick.map(q => {
          const on = same(value, q.date);
          return (
            <Pressable
              key={q.label}
              onPress={() => onChange(q.date)}
              style={[s.quick, on && { backgroundColor: accent, borderColor: accent }]}>
              <Text style={[s.quickText, on && { color: '#FFFFFF' }]}>{q.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <CalendarModal
        visible={open}
        value={value ?? today}
        accent={accent}
        onClose={() => setOpen(false)}
        onPick={d => {
          onChange(d);
          setOpen(false);
        }}
      />
    </View>
  );
}

export function CalendarModal({
  visible,
  value,
  accent,
  onClose,
  onPick,
}: {
  visible: boolean;
  value: Date;
  accent: string;
  onClose: () => void;
  onPick: (d: Date) => void;
}) {
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const [shownFor, setShownFor] = useState(visible);
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) setMonth(new Date(value.getFullYear(), value.getMonth(), 1));
  }
  const first = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const today = startOfDay().getTime();
  const picked = startOfDay(value).getTime();
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.head}>
            <Pressable onPress={() => shift(-1)} hitSlop={12} style={s.nav}>
              <View style={{ transform: [{ rotate: '180deg' }] }}>
                <Icon name="chevron-right" size={20} color={colors.text} />
              </View>
            </Pressable>
            <Text style={s.month}>
              {MONTHS[month.getMonth()]} {month.getFullYear()}
            </Text>
            <Pressable onPress={() => shift(1)} hitSlop={12} style={s.nav}>
              <Icon name="chevron-right" size={20} color={colors.text} />
            </Pressable>
          </View>
          <View style={s.weekRow}>
            {WEEK.map(w => (
              <Text key={w} style={s.week}>
                {w}
              </Text>
            ))}
          </View>
          {Array.from({ length: cells.length / 7 }, (_, r) => (
            <View key={r} style={s.weekRow}>
              {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
                if (!d) return <View key={i} style={s.cell} />;
                const date = new Date(month.getFullYear(), month.getMonth(), d);
                const t = date.getTime();
                const on = t === picked;
                return (
                  <Pressable key={i} style={s.cell} onPress={() => onPick(date)}>
                    <View style={[s.dayDot, on && { backgroundColor: accent }, !on && t === today && { borderColor: accent, borderWidth: 1.5 }]}>
                      <Text style={[s.day, on && { color: '#FFFFFF', fontWeight: '800' }]}>{d}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Pressable onPress={() => onPick(startOfDay())} style={s.todayBtn}>
            <Text style={[s.todayText, { color: accent }]}>Today</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#FFFDFB',
    marginRight: 8,
    marginBottom: 6,
  },
  clear: { marginLeft: 8 },
  value: { fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: 8 },
  quick: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginRight: 6,
    marginBottom: 6,
  },
  quickText: { fontSize: 13, fontWeight: '700', color: colors.text },
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  nav: { padding: 6 },
  month: { fontSize: 17, fontWeight: '800', color: colors.text },
  weekRow: { flexDirection: 'row' },
  week: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.sub, marginBottom: 6 },
  cell: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  day: { fontSize: 15, color: colors.text, fontWeight: '600' },
  todayBtn: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 8, marginTop: 4 },
  todayText: { fontSize: 15, fontWeight: '800' },
});
