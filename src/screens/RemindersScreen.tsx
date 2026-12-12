import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Image, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addDays,
  daysBetween,
  dayStr,
  formatAlarmAt,
  formatAlarmTime,
  KIND_ICON,
  KIND_LABEL,
  listReminders,
  nextAlarm,
  PaidRecord,
  PaidState,
  parseDay,
  Reminder,
  remindText,
  REPEAT_LABEL,
  restorePaidState,
  undoPayReminder,
  setReminderEnabled,
} from '../db/reminders';
import { AlarmPermissions, alarmPermissions, askNotificationPermission } from '../reminders/alarms';
import { ZaimNative } from '../native/ZaimNative';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Loading } from '../components/ui';
import { PayModal, PayResult } from '../components/PayModal';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import { formatMoney } from '../utils/money';
import { formatDate } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';

const HERO = require('../assets/reminder-hero.png');
/** Same cream as the picture's background. */
const HERO_BG = '#FEF6D3';
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const KIND_COLOR: Record<Reminder['kind'], { c: string; soft: string }> = {
  loan: { c: colors.purple, soft: colors.purpleSoft },
  bill: { c: colors.blue, soft: colors.blueSoft },
  rent: { c: colors.cashIn, soft: colors.cashInSoft },
  card: { c: colors.pink, soft: colors.pinkSoft },
  other: { c: colors.warn, soft: colors.warnSoft },
};

type Filter = 'all' | 'late' | 'week' | 'later' | 'paid';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'late', label: 'Late' },
  { key: 'week', label: 'This week' },
  { key: 'later', label: 'Later' },
  { key: 'paid', label: 'Paid' },
];

/**
 * Payment reminders: banner with what is due, a 7-day strip (tap a day to see only it), filter chips and cards.
 * "Paid" closes a reminder (or moves a repeating one to its next due day) and shows an Undo bar for a few seconds.
 */
export function RemindersScreen({ navigation }: RootScreenProps<'Reminders'>) {
  const currency = useStore(s => s.currency);
  const insets = useSafeAreaInsets();
  const list = useLiveQuery(() => listReminders());
  const [perm, setPerm] = useState<AlarmPermissions | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [day, setDay] = useState<string | null>(null);
  const [undo, setUndo] = useState<{
    id: string;
    title: string;
    state: PaidState;
    record: PaidRecord;
    next: string | null;
    where: string;
  } | null>(null);
  const [paying, setPaying] = useState<Reminder | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoAnim = useRef(new Animated.Value(0)).current;

  const checkPerm = useCallback(() => {
    alarmPermissions().then(setPerm);
  }, []);
  useFocusEffect(checkPerm);
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => st === 'active' && checkPerm());
    return () => sub.remove();
  }, [checkPerm]);
  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);
  // Fade the Undo bar in once it is on screen (starting before it is mounted leaves it invisible).
  const undoId = undo ? `${undo.id}|${undo.state.dueDay}` : null;
  useEffect(() => {
    if (!undoId) return;
    undoAnim.setValue(0);
    Animated.timing(undoAnim, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [undoId, undoAnim]);

  if (!list) return <Loading />;

  const today = dayStr(new Date());
  const open = list.filter(r => !r.doneAt);
  const groups: Record<Filter, Reminder[]> = {
    all: list,
    late: open.filter(r => r.dueDay < today),
    week: open.filter(r => r.dueDay >= today && daysBetween(today, r.dueDay) <= 6),
    later: open.filter(r => daysBetween(today, r.dueDay) > 6),
    paid: list.filter(r => r.doneAt),
  };
  const sum = (rs: Reminder[]) => rs.reduce((t, r) => t + (r.amount ?? 0), 0);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const dueOn = (d: string) => open.filter(r => r.dueDay === d);

  const showUndo = (u: NonNullable<typeof undo>) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(u);
    undoTimer.current = setTimeout(() => hideUndo(), 5000);
  };
  const hideUndo = () => {
    Animated.timing(undoAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setUndo(null));
  };

  const paid = async (r: Reminder, res: PayResult) => {
    setPaying(null);
    await dataChanged();
    showUndo({ id: r.id, title: r.title, ...res });
  };
  const doUndo = async () => {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    await undoPayReminder(undo.id, undo.state, undo.record);
    await dataChanged();
    hideUndo();
  };
  const toggle = async (r: Reminder) => {
    await setReminderEnabled(r.id, !r.enabled);
    await dataChanged();
    if (!r.enabled) askNotificationPermission().then(checkPerm).catch(() => {});
  };
  const reopen = async (r: Reminder) => {
    await restorePaidState(r.id, { dueDay: r.dueDay, doneAt: null, paidCount: Math.max(0, r.paidCount - 1), lastPaidAt: r.lastPaidAt });
    await dataChanged();
  };

  const card = (r: Reminder) => (
    <ReminderCard
      key={r.id}
      r={r}
      today={today}
      currency={currency}
      onPress={() => navigation.navigate('ReminderForm', { id: r.id })}
      onPaid={() => setPaying(r)}
      onToggle={() => toggle(r)}
      onReopen={() => reopen(r)}
    />
  );
  const section = (title: string, rs: Reminder[], tone?: string) =>
    rs.length ? (
      <View key={title}>
        <View style={s.secRow}>
          <Text style={[s.sec, tone ? { color: tone } : null]}>
            {title} <Text style={s.secCount}>{rs.length}</Text>
          </Text>
          {sum(rs) ? <Text style={[s.secSum, tone ? { color: tone } : null]}>{formatMoney(sum(rs), currency)}</Text> : null}
        </View>
        {rs.map(card)}
      </View>
    ) : null;

  let body: React.ReactNode;
  if (list.length === 0) {
    body = (
      <View style={s.empty}>
        <Text style={s.emptyTitle}>No reminders yet</Text>
        <Text style={s.emptyText}>
          Add a loan, bill, rent or any payment. Pick the due day and an alarm time, and get reminded on the day or days before.
        </Text>
        <Pressable
          onPress={() => navigation.navigate('ReminderForm')}
          style={({ pressed }) => [s.emptyBtn, pressed && { opacity: 0.85 }]}>
          <Icon name="plus" size={18} color="#FFFFFF" strokeWidth={2.8} />
          <Text style={s.emptyBtnText}>Add your first reminder</Text>
        </Pressable>
      </View>
    );
  } else if (day) {
    const rs = dueOn(day);
    body = (
      <>
        <View style={s.secRow}>
          <Text style={s.sec}>{day === today ? 'Today' : formatDate(parseDay(day).toISOString())}</Text>
          {sum(rs) ? <Text style={s.secSum}>{formatMoney(sum(rs), currency)}</Text> : null}
        </View>
        {rs.length ? rs.map(card) : <Text style={s.none}>Nothing due on this day.</Text>}
      </>
    );
  } else if (filter === 'all') {
    body = (
      <>
        {section('Late', groups.late, colors.danger)}
        {section('This week', groups.week)}
        {section('Later', groups.later)}
        {section('Paid', groups.paid, colors.sub)}
      </>
    );
  } else {
    body = groups[filter].length ? (
      <View style={{ marginTop: 6 }}>{groups[filter].map(card)}</View>
    ) : (
      <Text style={s.none}>
        {filter === 'late' ? 'Nothing late. Well done!' : filter === 'paid' ? 'Nothing paid yet.' : 'Nothing here.'}
      </Text>
    );
  }

  const late = groups.late;
  const anyAlarm = open.some(r => r.enabled);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 + insets.bottom }}>
        {/* Banner */}
        <View style={s.hero}>
          <Image source={HERO} style={s.heroArt} resizeMode="contain" />
          <View style={s.heroText}>
            <Text style={s.heroTitle}>Never miss a payment</Text>
            {list.length ? (
              <>
                <Text style={s.heroLabel}>Due this week</Text>
                <Text style={s.heroValue} numberOfLines={1} adjustsFontSizeToFit>
                  {formatMoney(sum(groups.week), currency)}
                </Text>
                <Text style={s.heroSub}>
                  {groups.week.length} payment{groups.week.length === 1 ? '' : 's'}
                </Text>
                {late.length ? (
                  <Pressable
                    onPress={() => {
                      setDay(null);
                      setFilter('late');
                    }}
                    style={s.latePill}>
                    <Icon name="circle-alert" size={14} color="#FFFFFF" strokeWidth={2.6} />
                    <Text style={s.latePillText} numberOfLines={1}>
                      {late.length} late · {formatMoney(sum(late), currency)}
                    </Text>
                  </Pressable>
                ) : (
                  <View style={s.okPill}>
                    <Icon name="circle-check" size={14} color={colors.cashIn} strokeWidth={2.6} />
                    <Text style={s.okPillText}>Nothing late</Text>
                  </View>
                )}
              </>
            ) : (
              <Text style={s.heroSub}>Loans, bills, rent… with an alarm before they are due.</Text>
            )}
          </View>
        </View>

        {/* Permissions */}
        {anyAlarm && perm && !perm.notifications ? (
          <Warn
            icon="bell-off"
            text="Notifications are off, so reminders can't ring."
            action="Turn on"
            onPress={async () => {
              const ok = await askNotificationPermission().catch(() => false);
              if (!ok) await ZaimNative.openNotificationSettings().catch(() => {});
              checkPerm();
            }}
          />
        ) : null}
        {anyAlarm && perm && perm.notifications && !perm.exact ? (
          <Warn
            icon="alarm-clock"
            text="Alarms may ring a few minutes late. Allow exact alarms to ring on time."
            action="Allow"
            onPress={() => ZaimNative.openExactAlarmSettings().catch(() => {})}
          />
        ) : null}

        {list.length ? (
          <>
            {/* Next 7 days */}
            <View style={s.strip}>
              {week.map(d => {
                const n = dueOn(d).length;
                const on = day === d;
                const date = parseDay(d);
                return (
                  <Pressable key={d} onPress={() => setDay(on ? null : d)} style={[s.dayCell, on && s.dayCellOn]}>
                    <Text style={[s.dayName, on && { color: '#FFE3D4' }]}>{d === today ? 'Today' : WEEKDAY[date.getDay()]}</Text>
                    <Text style={[s.dayNum, on && { color: '#FFFFFF' }]}>{date.getDate()}</Text>
                    <View style={s.dots}>
                      {Array.from({ length: Math.min(n, 3) }, (_, i) => (
                        <View key={i} style={[s.dot, { backgroundColor: on ? '#FFFFFF' : colors.primary }]} />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* Filters */}
            {day ? (
              <Pressable onPress={() => setDay(null)} style={s.dayChip}>
                <Icon name="calendar" size={14} color={colors.primary} />
                <Text style={s.dayChipText}>
                  Showing {day === today ? 'today' : formatDate(parseDay(day).toISOString())}
                </Text>
                <Icon name="x" size={15} color={colors.primary} />
              </Pressable>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
                {FILTERS.map(f => {
                  const on = filter === f.key;
                  const n = groups[f.key].length;
                  const tone = f.key === 'late' && n ? colors.danger : colors.primary;
                  return (
                    <Pressable
                      key={f.key}
                      onPress={() => setFilter(f.key)}
                      style={[s.chip, on && { backgroundColor: tone, borderColor: tone }]}>
                      <Text style={[s.chipText, on && { color: '#FFFFFF' }]}>{f.label}</Text>
                      <View style={[s.chipCount, { backgroundColor: on ? 'rgba(255,255,255,0.25)' : colors.bg }]}>
                        <Text style={[s.chipCountText, on ? { color: '#FFFFFF' } : f.key === 'late' && n ? { color: colors.danger } : null]}>
                          {n}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </>
        ) : null}

        {body}
      </ScrollView>

      {undo ? (
        <Animated.View
          style={[
            s.undo,
            // Fade only: a native-driven slide moves the bar on screen but not where taps are matched,
            // so a tap on UNDO could reach the card underneath.
            { bottom: 96 + insets.bottom, opacity: undoAnim },
          ]}>
          <Icon name="circle-check" size={18} color="#7EE2A8" />
          <Text style={s.undoText} numberOfLines={2}>
            {undo.title} paid{undo.where}
            {undo.next ? `. Next due ${formatDate(parseDay(undo.next).toISOString())}` : ''}
          </Text>
          <Pressable onPress={doUndo} hitSlop={10}>
            <Text style={s.undoBtn}>UNDO</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      <PayModal reminder={paying} onClose={() => setPaying(null)} onDone={res => paying && paid(paying, res)} />

      {list.length ? (
        <Pressable
          onPress={() => navigation.navigate('ReminderForm')}
          accessibilityLabel="New reminder"
          style={({ pressed }) => [s.fab, { bottom: 24 + insets.bottom }, pressed && { opacity: 0.85 }]}>
          <Icon name="plus" size={24} color="#FFFFFF" strokeWidth={2.8} />
          <Text style={s.fabText}>Reminder</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Warn({ icon, text, action, onPress }: { icon: string; text: string; action: string; onPress: () => void }) {
  return (
    <View style={s.warn}>
      <Icon name={icon} size={20} color={colors.warn} />
      <Text style={s.warnText}>{text}</Text>
      <Pressable onPress={onPress} style={({ pressed }) => [s.warnBtn, pressed && { opacity: 0.8 }]}>
        <Text style={s.warnBtnText}>{action}</Text>
      </Pressable>
    </View>
  );
}

/** "Today", "Tomorrow", "In 3 days", "2 days late" as a coloured badge. */
function DueBadge({ due, today }: { due: string; today: string }) {
  const n = daysBetween(today, due);
  const [text, fg, bg] =
    n < 0
      ? [`${-n} day${n === -1 ? '' : 's'} late`, '#FFFFFF', colors.danger]
      : n === 0
      ? ['Today', '#FFFFFF', colors.primary]
      : n === 1
      ? ['Tomorrow', colors.primaryDark, colors.primarySoft]
      : n <= 6
      ? [`In ${n} days`, colors.primaryDark, colors.primarySoft]
      : [`In ${n} days`, colors.sub, colors.bg];
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

function ReminderCard({
  r,
  today,
  currency,
  onPress,
  onPaid,
  onToggle,
  onReopen,
}: {
  r: Reminder;
  today: string;
  currency: string;
  onPress: () => void;
  onPaid: () => void;
  onToggle: () => void;
  onReopen: () => void;
}) {
  const col = KIND_COLOR[r.kind];
  const isDone = !!r.doneAt;
  const next = !isDone && r.enabled ? nextAlarm(r, new Date()) : null;
  const stripe = isDone ? colors.cashIn : r.dueDay < today ? colors.danger : col.c;

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.88 }]}>
      <View style={[s.stripe, { backgroundColor: stripe }]} />
      <View style={s.cardBody}>
        <View style={s.top}>
          <View style={[s.icon, { backgroundColor: isDone ? colors.cashInSoft : col.soft }]}>
            <Icon name={isDone ? 'circle-check' : KIND_ICON[r.kind]} size={20} color={isDone ? colors.cashIn : col.c} strokeWidth={2.4} />
          </View>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={[s.title, isDone && s.titleDone]} numberOfLines={1}>
              {r.title}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {KIND_LABEL[r.kind]} · {formatDate(parseDay(r.dueDay).toISOString())}
              {r.repeat !== 'none' ? ` · ${REPEAT_LABEL[r.repeat]}` : ''}
            </Text>
          </View>
          {isDone ? (
            <View style={[s.badge, { backgroundColor: colors.cashInSoft }]}>
              <Text style={[s.badgeText, { color: colors.cashIn }]}>Paid</Text>
            </View>
          ) : (
            <DueBadge due={r.dueDay} today={today} />
          )}
        </View>

        {r.amount ? (
          <Text style={[s.amount, isDone && { color: colors.sub }]}>{formatMoney(r.amount, currency)}</Text>
        ) : null}

        <View style={s.bottom}>
          {isDone ? (
            <Text style={[s.alarmText, { flex: 1 }]}>Paid on {formatDate(r.doneAt!)}</Text>
          ) : (
            <>
              <Icon name={r.enabled ? 'bell-ring' : 'bell-off'} size={15} color={r.enabled ? colors.primary : colors.faint} />
              <Text style={[s.alarmText, !r.enabled && { color: colors.faint }]} numberOfLines={3}>
                {r.enabled
                  ? `${formatAlarmTime(r.alarmTime)} · ${remindText(r.daysBefore, r.remindMode)}${next ? `\nNext ring ${formatAlarmAt(next)}` : ''}`
                  : 'Alarm off'}
              </Text>
              <Switch
                value={r.enabled}
                onValueChange={onToggle}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor="#FFFFFF"
                style={s.switch}
              />
            </>
          )}
          {isDone ? (
            r.repeat === 'none' ? (
              <Pressable onPress={onReopen} style={[s.btn, { backgroundColor: colors.bg }]} hitSlop={6}>
                <Icon name="rotate-ccw" size={15} color={colors.sub} />
                <Text style={[s.btnText, { color: colors.sub }]}>Not paid</Text>
              </Pressable>
            ) : null
          ) : (
            <Pressable onPress={onPaid} style={({ pressed }) => [s.btn, { backgroundColor: colors.cashIn }, pressed && { opacity: 0.85 }]} hitSlop={6}>
              <Icon name="check" size={15} color="#FFFFFF" strokeWidth={3} />
              <Text style={[s.btnText, { color: '#FFFFFF' }]}>Paid</Text>
            </Pressable>
          )}
        </View>
        {r.repeat !== 'none' && r.paidCount > 0 && !isDone ? (
          <Text style={s.paidNote}>
            Paid {r.paidCount} time{r.paidCount === 1 ? '' : 's'}
            {r.lastPaidAt ? `, last on ${formatDate(r.lastPaidAt)}` : ''}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  hero: {
    backgroundColor: HERO_BG,
    borderRadius: radius.lg,
    overflow: 'hidden',
    minHeight: 178,
    marginBottom: 12,
    ...shadow,
  },
  // 42% wide keeps the picture shorter than the card (min 178), so the hair is never cut off at the top.
  heroArt: { position: 'absolute', right: 4, bottom: 0, width: '34%', maxHeight: 140, height: undefined, aspectRatio: 640 / 564 },
  heroText: { width: '64%', paddingVertical: 16, paddingLeft: 18 },
  heroTitle: { fontSize: 19, fontWeight: '900', color: colors.text, lineHeight: 23 },
  heroLabel: { fontSize: 12, fontWeight: '700', color: colors.sub, marginTop: 10 },
  heroValue: { fontSize: 22, fontWeight: '900', color: colors.primary, marginTop: 1 },
  heroSub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  latePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 10,
  },
  latePillText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12, marginLeft: 5 },
  okPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 10,
  },
  okPillText: { color: colors.cashIn, fontWeight: '800', fontSize: 12, marginLeft: 5 },
  warn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.warnSoft,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 10,
  },
  warnText: { flex: 1, fontSize: 13, color: colors.text, marginHorizontal: 10 },
  warnBtn: { backgroundColor: colors.warn, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7 },
  warnBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  strip: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 6,
    ...shadow,
  },
  dayCell: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.md },
  dayCellOn: { backgroundColor: colors.primary },
  dayName: { fontSize: 11, fontWeight: '700', color: colors.sub },
  dayNum: { fontSize: 18, fontWeight: '900', color: colors.text, marginTop: 2 },
  dots: { flexDirection: 'row', height: 6, marginTop: 4 },
  dot: { width: 5, height: 5, borderRadius: 3, marginHorizontal: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginRight: 8,
  },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.text },
  chipCount: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  chipCountText: { fontSize: 12, fontWeight: '800', color: colors.sub },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
  },
  dayChipText: { fontSize: 14, fontWeight: '700', color: colors.primaryDark, marginHorizontal: 6 },
  secRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 8 },
  sec: { fontSize: 17, fontWeight: '800', color: colors.text },
  secCount: { fontSize: 14, fontWeight: '800', color: colors.faint },
  secSum: { fontSize: 15, fontWeight: '800', color: colors.text },
  none: { textAlign: 'center', color: colors.sub, fontSize: 14, marginTop: 28 },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    marginBottom: 10,
    overflow: 'hidden',
    ...shadow,
  },
  stripe: { width: 5 },
  cardBody: { flex: 1, padding: 14 },
  top: { flexDirection: 'row', alignItems: 'center' },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 16, fontWeight: '800', color: colors.text },
  titleDone: { textDecorationLine: 'line-through', color: colors.sub },
  sub: { fontSize: 13, color: colors.sub, marginTop: 2 },
  badge: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '900' },
  amount: { fontSize: 22, fontWeight: '900', color: colors.text, marginTop: 10, marginLeft: 54 },
  bottom: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  alarmText: { flex: 1, fontSize: 12, color: colors.sub, marginLeft: 6, lineHeight: 17 },
  switch: { transform: [{ scale: 0.85 }], marginRight: 4 },
  btn: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  btnText: { fontSize: 14, fontWeight: '800', marginLeft: 5 },
  paidNote: { fontSize: 11, color: colors.faint, marginTop: 6 },
  empty: { alignItems: 'center', paddingHorizontal: 12, paddingTop: 18 },
  emptyTitle: { fontSize: 20, fontWeight: '900', color: colors.text },
  emptyText: { fontSize: 14, color: colors.sub, textAlign: 'center', lineHeight: 20, marginTop: 8 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    paddingVertical: 14,
    marginTop: 20,
    ...shadow,
  },
  emptyBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginLeft: 8 },
  undo: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.text,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    elevation: 8,
  },
  undoText: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600', marginHorizontal: 10 },
  undoBtn: { color: '#FFB48F', fontSize: 14, fontWeight: '900' },
  fab: {
    position: 'absolute',
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    ...shadow,
    shadowOpacity: 0.25,
    elevation: 6,
  },
  fabText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginLeft: 6 },
});
