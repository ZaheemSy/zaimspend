package com.zaimspend

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray

/**
 * Payment reminders (JS: src/reminders/alarms.ts, src/db/reminders.ts).
 *
 * JS works out every alarm (time, title, text) and hands the whole list over with [replaceAll].
 * The list is kept in SharedPreferences so [restore] can set the alarms again after the phone restarts
 * (alarms are lost on reboot). Each alarm is a broadcast to [ReminderReceiver], which shows the notification.
 */
object ReminderAlarms {
  const val CHANNEL_ID = "zaim_reminders"
  private const val PREFS = "zaimspend_reminders"
  private const val KEY_LIST = "alarms"
  private const val KEY_COUNT = "count"
  private const val REQ_BASE = 9000
  const val EXTRA_TITLE = "title"
  const val EXTRA_BODY = "body"
  const val EXTRA_NID = "nid"

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun canExact(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    return am.canScheduleExactAlarms()
  }

  private fun pending(ctx: Context, index: Int, title: String?, body: String?, nid: Int, flags: Int): PendingIntent? {
    val intent = Intent(ctx, ReminderReceiver::class.java).apply {
      action = "com.zaimspend.REMINDER_$index"
      if (title != null) putExtra(EXTRA_TITLE, title)
      if (body != null) putExtra(EXTRA_BODY, body)
      putExtra(EXTRA_NID, nid)
    }
    return PendingIntent.getBroadcast(ctx, REQ_BASE + index, intent, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Cancels the alarms set before and sets these instead. Returns how many were set. */
  fun replaceAll(ctx: Context, json: String): Int {
    cancelAll(ctx)
    prefs(ctx).edit().putString(KEY_LIST, json).apply()
    return schedule(ctx, json)
  }

  /** After a restart / app update: set the saved alarms again. */
  fun restore(ctx: Context) {
    val json = prefs(ctx).getString(KEY_LIST, null) ?: return
    cancelAll(ctx)
    schedule(ctx, json)
  }

  private fun cancelAll(ctx: Context) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val count = prefs(ctx).getInt(KEY_COUNT, 0)
    for (i in 0 until count) {
      pending(ctx, i, null, null, 0, PendingIntent.FLAG_NO_CREATE)?.let {
        am.cancel(it)
        it.cancel()
      }
    }
    prefs(ctx).edit().putInt(KEY_COUNT, 0).apply()
  }

  private fun schedule(ctx: Context, json: String): Int {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val list = try { JSONArray(json) } catch (e: Exception) { JSONArray() }
    val now = System.currentTimeMillis()
    val exact = canExact(ctx)
    var set = 0
    for (i in 0 until list.length()) {
      val o = list.optJSONObject(i) ?: continue
      val at = o.optLong("at", 0L)
      if (at <= now) continue
      val pi = pending(ctx, i, o.optString("title"), o.optString("body"), o.optInt("nid", REQ_BASE + i), PendingIntent.FLAG_UPDATE_CURRENT)
        ?: continue
      try {
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        set++
      } catch (e: SecurityException) {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        set++
      }
    }
    // Indexes up to list.length() may hold an alarm; remember them so the next replaceAll cancels them.
    prefs(ctx).edit().putInt(KEY_COUNT, list.length()).apply()
    return set
  }

  fun ensureChannel(ctx: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return
    val ch = NotificationChannel(CHANNEL_ID, "Payment reminders", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Loans, bills and other payments you asked to be reminded of"
      enableVibration(true)
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
    }
    nm.createNotificationChannel(ch)
  }

  fun show(ctx: Context, nid: Int, title: String, body: String) {
    ensureChannel(ctx)
    val nmc = NotificationManagerCompat.from(ctx)
    if (!nmc.areNotificationsEnabled()) return
    // Tap: open the Reminders page.
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("zaimspend://app/reminders")).apply {
      setClass(ctx, MainActivity::class.java)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val tap = PendingIntent.getActivity(ctx, nid, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_stat_reminder)
      .setColor(0xFFFC4C02.toInt())
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .setContentIntent(tap)
      .build()
    try {
      nmc.notify(nid, n)
    } catch (e: SecurityException) {
      // Notification permission was taken away.
    }
  }
}

/** An alarm went off: show the reminder. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val title = intent.getStringExtra(ReminderAlarms.EXTRA_TITLE) ?: "Payment reminder"
    val body = intent.getStringExtra(ReminderAlarms.EXTRA_BODY) ?: ""
    val nid = intent.getIntExtra(ReminderAlarms.EXTRA_NID, 9000)
    ReminderAlarms.show(context, nid, title, body)
  }
}

/** Alarms are cleared when the phone restarts or the app is updated: set them again. */
class ReminderBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> ReminderAlarms.restore(context)
    }
  }
}
