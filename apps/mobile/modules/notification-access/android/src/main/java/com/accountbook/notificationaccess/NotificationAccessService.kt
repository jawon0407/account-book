package com.accountbook.notificationaccess

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.app.Notification
import android.os.SystemClock

/** 새 알림만 판독한다. 명시적 background 빌드만 최소 거래를 전송하며 과거 조회/원문 저장은 없다. */
class NotificationAccessService : NotificationListenerService() {
  override fun onCreate() { super.onCreate(); CardReminders.initialize(this); BackgroundNotificationRuntime.initialize(this) }
  companion object {
    @Volatile var connected = false; private set
    private val sourcePolicy = CaptureSourcePolicy(BuildConfig.SYNTHETIC_CAPTURE_ONLY)
    val capture = CaptureEngine(sourcePolicy.packageName) { SystemClock.elapsedRealtime() }
  }
  override fun onListenerConnected() { super.onListenerConnected(); connected = true; capture.connection(true); BackgroundNotificationRuntime.engine.connection(true) }
  override fun onListenerDisconnected() { connected = false; capture.connection(false); BackgroundNotificationRuntime.engine.connection(false); super.onListenerDisconnected() }
  override fun onDestroy() { connected = false; capture.connection(false); BackgroundNotificationRuntime.engine.connection(false); super.onDestroy() }
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val source = sbn?.packageName ?: return
    if (source == packageName) return
    // Reject unapproved packages before inspecting the notification or preparing its contents.
    if (source != sourcePolicy.packageName && source !in NotificationSourceParser.bankPackages) return
    val tag = sbn.tag
    val accepted = if (BuildConfig.BACKGROUND_CAPTURE_ENABLED)
      BackgroundNotificationRuntime.engine.accepts(source, tag)
    else sourcePolicy.accepts(source, tag)
    if (!accepted) return
    val notification = sbn.notification ?: return
    val content = {
      // toString 전에 길이를 제한하며 bigText와 text를 합쳐 이중 판독하지 않는다.
      val extras = notification.extras
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)
      val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
      val body = if (!big.isNullOrEmpty()) big else extras.getCharSequence(Notification.EXTRA_TEXT)
      if ((title?.length ?: 0) > 100 || (body?.length ?: 0) > 2048) "" to ""
      else title?.toString().orEmpty() to body?.toString().orEmpty()
    }
    if (BuildConfig.BACKGROUND_CAPTURE_ENABLED) {
      BackgroundNotificationRuntime.receive(sbn.key, source, tag,
        notification.flags and Notification.FLAG_GROUP_SUMMARY != 0, sbn.postTime, content)
      return
    }
    capture.receive(sbn.key, source,
      notification.flags and Notification.FLAG_GROUP_SUMMARY != 0,
      System.currentTimeMillis(), sbn.postTime, content)
  }
}
