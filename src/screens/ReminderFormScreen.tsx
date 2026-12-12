import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/AppText';
import {
  buildAlarms,
  createReminder,
  dayStr,
  deleteReminder,
  formatAlarmAt,
  getReminder,
  KIND_ICON,
  KIND_LABEL,
  MAX_DAYS_BEFORE,
  parseDay,
  Reminder,
  ReminderKind,
  ReminderRepeat,
  RemindMode,
  REPEAT_LABEL,
  remindText,
  updateReminder,
} from '../db/reminders';
import { askNotificationPermission } from '../reminders/alarms';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Card, Chip, Field, Screen } from '../components/ui';
import { DateField } from '../components/DateField';
import { TimeField } from '../components/TimeField';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { parseAmount, toInputString, currencySign } from '../utils/money';
import { startOfDay } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';

const KINDS: ReminderKind[] = ['loan', 'bill', 'rent', 'card', 'other'];
const REPEATS: ReminderRepeat[] = ['none', 'weekly', 'monthly', 'yearly'];
const DAY_SHORTCUTS = [0, 1, 2, 3, 7];
const MODES: { key: RemindMode; label: string }[] = [
  { key: 'before', label: 'Only that day' },
  { key: 'both', label: 'That day + due day' },
  { key: 'daily', label: 'Every day till due day' },
];
const NAME_HINT: Record<ReminderKind, string> = {
  loan: 'e.g. Car loan EMI',
  bill: 'e.g. DEWA bill',
  rent: 'e.g. Flat rent',
  card: 'e.g. Credit card payment',
  other: 'e.g. School fees',
};

/** Add or edit a payment reminder: name, type, amount, due day, alarm time, how many days before, repeat. */
export function ReminderFormScreen({ route, navigation }: RootScreenProps<'ReminderForm'>) {
  const id = route.params?.id;
  const currency = useStore(s => s.currency);
  const [loaded, setLoaded] = useState<Reminder | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ReminderKind>('bill');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState<Date | null>(null);
  const [time, setTime] = useState('09:00');
  const [daysBefore, setDaysBefore] = useState(1);
  const [mode, setMode] = useState<RemindMode>('both');
  const [repeat, setRepeat] = useState<ReminderRepeat>('none');
  const [enabled, setEnabled] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit reminder' : 'New reminder' });
  }, [navigation, id]);

  useEffect(() => {
    if (!id) return;
    getReminder(id).then(r => {
      if (!r) return;
      setLoaded(r);
      setTitle(r.title);
      setKind(r.kind);
      setAmount(r.amount ? toInputString(r.amount) : '');
      setDue(parseDay(r.dueDay));
      setTime(r.alarmTime);
      setDaysBefore(r.daysBefore);
      setMode(r.remindMode);
      setRepeat(r.repeat);
      setEnabled(r.enabled);
      setNote(r.note ?? '');
    });
  }, [id]);

  const amountMinor = amount.trim() ? parseAmount(amount) : null;
  const amountBad = !!amount.trim() && (amountMinor == null || amountMinor < 0);

  const input = () => ({
    title,
    kind,
    amount: amountMinor,
    note,
    dueDay: due ? dayStr(due) : '',
    alarmTime: time,
    daysBefore,
    remindMode: mode,
    repeat,
    enabled,
  });

  // The next few alarms, so the user sees what they set.
  const preview = useMemo(() => {
    if (!due) return [];
    const d = dayStr(due);
    const draft: Reminder = {
      id: 'draft',
      title: title || 'Reminder',
      kind,
      amount: amountMinor,
      note: null,
      startDay: loaded && loaded.dueDay === d && loaded.repeat === repeat ? loaded.startDay : d,
      dueDay: d,
      alarmTime: time,
      daysBefore,
      remindMode: mode,
      repeat,
      enabled: true,
      doneAt: null,
      paidCount: 0,
      lastPaidAt: null,
      createdAt: '',
      updatedAt: '',
      payKind: null,
      payTarget: null,
      payCategory: null,
    };
    return buildAlarms([draft], new Date(), currency).slice(0, 5);
  }, [due, title, kind, amountMinor, time, daysBefore, mode, repeat, currency, loaded]);

  const save = async () => {
    setSaving(true);
    try {
      if (id) await updateReminder(id, input());
      else await createReminder(input());
      await dataChanged();
      if (enabled) await askNotificationPermission().catch(() => false);
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id) return;
    Alert.alert(`Delete "${title}"?`, 'Its alarms are removed too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteReminder(id);
          await dataChanged();
          navigation.goBack();
        },
      },
    ]);
  };

  const step = (n: number) => setDaysBefore(Math.max(0, Math.min(MAX_DAYS_BEFORE, daysBefore + n)));
  const today = startOfDay();
  const lateDue = due && startOfDay(due).getTime() < today.getTime();

  return (
    <Screen>
      <Card>
        <Text style={s.label}>Type</Text>
        <View style={s.wrap}>
          {KINDS.map(k => (
            <Chip key={k} label={KIND_LABEL[k]} icon={KIND_ICON[k]} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
        <Field
          label="Name"
          value={title}
          onChangeText={t => {
            setTitle(t);
            setError(null);
          }}
          placeholder={NAME_HINT[kind]}
          autoFocus={!id}
        />
        <Field
          label={`Amount (optional, ${currencySign(currency)})`}
          value={amount}
          onChangeText={setAmount}
          placeholder="0.00"
          keyboardType="decimal-pad"
        />
        {amountBad ? <Text style={s.err}>Amount is not valid</Text> : null}
        <DateField label="Due day" value={due} onChange={setDue} placeholder="Pick a day" future />
        {lateDue ? <Text style={s.hint}>This day has passed: it shows as late until you mark it paid.</Text> : null}
      </Card>

      <Card>
        <View style={[s.row, { marginBottom: 12 }]}>
          <Icon name={enabled ? 'bell-ring' : 'bell-off'} size={20} color={enabled ? colors.primary : colors.faint} />
          <Text style={s.switchText}>Alarm</Text>
          <Switch
            value={enabled}
            onValueChange={setEnabled}
            trackColor={{ true: colors.primary, false: colors.border }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={!enabled && { opacity: 0.45 }} pointerEvents={enabled ? 'auto' : 'none'}>
          <TimeField label="Alarm time" value={time} onChange={setTime} />

          <Text style={s.label}>Remind me</Text>
          <View style={s.stepper}>
            <Pressable onPress={() => step(-1)} style={s.stepBtn} hitSlop={6} accessibilityLabel="One day less">
              <Icon name="minus" size={20} color={daysBefore === 0 ? colors.faint : colors.text} />
            </Pressable>
            <Text style={s.stepText}>{daysBefore === 0 ? 'On the due day' : `${daysBefore} day${daysBefore === 1 ? '' : 's'} before`}</Text>
            <Pressable onPress={() => step(1)} style={s.stepBtn} hitSlop={6} accessibilityLabel="One day more">
              <Icon name="plus" size={20} color={daysBefore >= MAX_DAYS_BEFORE ? colors.faint : colors.text} />
            </Pressable>
          </View>
          <View style={[s.wrap, { marginTop: 10 }]}>
            {DAY_SHORTCUTS.map(n => (
              <Chip key={n} label={n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'}`} selected={daysBefore === n} onPress={() => setDaysBefore(n)} />
            ))}
          </View>

          {daysBefore > 0 ? (
            <>
              <Text style={[s.label, { marginTop: 4 }]}>Ring on</Text>
              <View style={s.wrap}>
                {MODES.map(m => (
                  <Chip key={m.key} label={m.label} selected={mode === m.key} onPress={() => setMode(m.key)} />
                ))}
              </View>
            </>
          ) : null}

          <Text style={[s.label, { marginTop: 4 }]}>Repeat</Text>
          <View style={s.wrap}>
            {REPEATS.map(r => (
              <Chip key={r} label={REPEAT_LABEL[r]} icon={r === 'none' ? undefined : 'repeat'} selected={repeat === r} onPress={() => setRepeat(r)} />
            ))}
          </View>

          <View style={s.preview}>
            <Text style={s.previewHead}>
              {remindText(daysBefore, mode)} · {REPEAT_LABEL[repeat].toLowerCase()}
            </Text>
            {!due ? (
              <Text style={s.previewLine}>Pick the due day to see when it rings.</Text>
            ) : preview.length === 0 ? (
              <Text style={s.previewLine}>No alarm left to ring: these times have passed.</Text>
            ) : (
              preview.map(a => (
                <View key={a.at} style={s.previewRow}>
                  <Icon name="bell" size={14} color={colors.primary} />
                  <Text style={s.previewLine}>
                    {formatAlarmAt(a.at)}
                    <Text style={{ color: colors.sub }}>{`  ·  ${a.body.split(' · ').pop()}`}</Text>
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
      </Card>

      <Card>
        <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. account number, who to pay" multiline />
        {error ? <Text style={s.err}>{error}</Text> : null}
        <Button title="Save" icon="check" onPress={save} loading={saving} disabled={!title.trim() || !due || amountBad} />
      </Card>
      {id ? <Button title="Delete reminder" icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center' },
  err: { color: colors.danger, marginTop: -6, marginBottom: 10 },
  hint: { color: colors.warn, marginTop: -6, marginBottom: 6, fontSize: 13 },
  switchText: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.text, marginLeft: 10 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: '#FFFDFB',
  },
  stepBtn: { width: 50, height: 48, alignItems: 'center', justifyContent: 'center' },
  stepText: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.text },
  preview: { backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 12, marginTop: 6 },
  previewHead: { fontSize: 13, fontWeight: '800', color: colors.primaryDark, marginBottom: 6 },
  previewRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  previewLine: { fontSize: 13, color: colors.text, marginLeft: 6, flexShrink: 1 },
});
