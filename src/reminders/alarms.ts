import { PermissionsAndroid, Platform } from 'react-native';
import { buildAlarms, listReminders } from '../db/reminders';
import { getCurrency } from '../db/repo';
import { ZaimNative } from '../native/ZaimNative';

/**
 * Puts the reminders' alarms on the phone (native AlarmManager, see ReminderAlarms.kt).
 * Replaces everything set before, so it is safe to call after any change. Android keeps the list and sets it
 * again after a restart. Called from dataChanged(), at app start and when the app comes back to the front.
 */
export async function syncReminderAlarms(): Promise<number> {
  const [list, currency] = await Promise.all([listReminders(), getCurrency()]);
  const alarms = buildAlarms(list, new Date(), currency).map(a => ({ at: a.at, nid: a.nid, title: a.title, body: a.body }));
  await ZaimNative.setReminderAlarms(JSON.stringify(alarms));
  return alarms.length;
}

export interface AlarmPermissions {
  /** Notifications may be shown. */
  notifications: boolean;
  /** Alarms ring at the exact minute (otherwise Android may delay them a little). */
  exact: boolean;
}

export async function alarmPermissions(): Promise<AlarmPermissions> {
  try {
    return await ZaimNative.reminderPermissions();
  } catch {
    return { notifications: true, exact: true };
  }
}

/** Asks for the notification permission (Android 13+). Returns true when allowed. */
export async function askNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) < 33) return (await alarmPermissions()).notifications;
  const r = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as any);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}
