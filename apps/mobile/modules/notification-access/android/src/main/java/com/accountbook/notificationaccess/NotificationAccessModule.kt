package com.accountbook.notificationaccess

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner

/** JS에는 현재 OS 상태와 명시적 설정 이동만 제공한다. 권한을 대신 허용하지 않는다. */
class NotificationAccessModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AccountBookNotificationAccess")
    lateinit var photoPicker: AppContextActivityResultLauncher<String, String?>
    RegisterActivityContracts {
      photoPicker = registerForActivityResult(ProfilePhotoContract())
    }
    AsyncFunction("pickProfileImageUri") Coroutine { ->
      photoPicker.launch("profile")
    }
    fun bills():CardReminders { CardReminders.initialize(requireNotNull(appContext.reactContext));return CardReminders }
    fun foreground():Boolean {
      val a=appContext.currentActivity ?: return false
      return !a.isFinishing && !a.isDestroyed && (a as? LifecycleOwner)?.lifecycle?.currentState==Lifecycle.State.RESUMED
    }
    AsyncFunction("billPreferences"){ u:String,d:String -> bills().preferences(u,d) }
    AsyncFunction("billWriteTicket"){ bills().writeTicket() }
    AsyncFunction("configureBill"){ u:String,d:String,cv:Int,nv:Int,z:String,time:Int,epoch:Int ->
      foreground() && bills().configureIfCurrent(epoch,u,d,cv,nv,z,time)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("observeBillAuthority"){u:String,d:String,c:Boolean,v:Int,active:Boolean -> bills().observeAuthority(u,d,c,v,active)}
    AsyncFunction("observeBillZone"){u:String,d:String,z:String,v:Int -> bills().observeZone(u,d,z,v)}
    AsyncFunction("clearBill"){u:String,d:String,cv:Int,nv:Int -> bills().clearMatching(u,d,cv,nv)}
    AsyncFunction("clearAllBills"){ bills().clear() }
    AsyncFunction("readBillDetail"){u:String,d:String,cv:Int,nv:Int,key:String ->
      if(foreground()) bills().detail(u,d,cv,nv,key) else null
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("getBillReminderDisplayStatus") {
      CardReminders.displayStatus(requireNotNull(appContext.reactContext))
    }
    AsyncFunction("finishBillAuthority") { nonce:String, verdict:String -> BillDueJob.resolve(nonce,verdict) }
    Constants("backgroundCaptureEnabled" to BuildConfig.BACKGROUND_CAPTURE_ENABLED,
      "syntheticCaptureOnly" to BuildConfig.SYNTHETIC_CAPTURE_ONLY,
      "liveCaptureEnabled" to BuildConfig.LIVE_CAPTURE_ENABLED)
    OnActivityEntersForeground {
      NotificationAccessService.capture.foreground(true)
      appContext.reactContext?.let { runCatching { CardReminders.resume(it) } }
    }
    OnActivityEntersBackground { CardReminders.pause(); NotificationAccessService.capture.foreground(false) }
    OnDestroy { NotificationAccessService.capture.stop(); BackgroundNotificationRuntime.engine.stop() }
    AsyncFunction("prepareBackgroundCapture") {
      check(BuildConfig.BACKGROUND_CAPTURE_ENABLED)
      BackgroundNotificationRuntime.engine.prepareStart()
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("startBackgroundCapture") { origin: String, token: String, userId: String, deviceId: String, collector: Int, consent: Int, ticket: Long, pilotSource: String? ->
      check(BuildConfig.BACKGROUND_CAPTURE_ENABLED)
      val activity = appContext.currentActivity
      check(activity != null && !activity.isFinishing && !activity.isDestroyed &&
        (activity as? LifecycleOwner)?.lifecycle?.currentState == Lifecycle.State.RESUMED)
      val session = BackgroundCaptureSession.create(origin, token, userId, deviceId, collector, consent, BuildConfig.CAPTURE_API_ORIGIN, pilotSource)
      BackgroundNotificationRuntime.engine.start(session, ticket)
    }.runOnQueue(Queues.DEFAULT)
    AsyncFunction("stopBackgroundCapture") { BackgroundNotificationRuntime.engine.stopForUser() }.runOnQueue(Queues.DEFAULT)
    AsyncFunction("backgroundCaptureSnapshot") { BackgroundNotificationRuntime.engine.snapshot() }.runOnQueue(Queues.MAIN)
    AsyncFunction("beginCapture") {
      check(BuildConfig.SYNTHETIC_CAPTURE_ONLY && !BuildConfig.BACKGROUND_CAPTURE_ENABLED)
      val activity = appContext.currentActivity
      // Alert can still own window focus when its confirm callback runs. A resumed
      // Activity is the foreground boundary; pause/destroy callbacks still stop capture.
      val resumed = activity != null && !activity.isFinishing && !activity.isDestroyed &&
        (activity as? LifecycleOwner)?.lifecycle?.currentState == Lifecycle.State.RESUMED
      NotificationAccessService.capture.begin(System.currentTimeMillis(), activityResumed = resumed)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("beginCaptureVerification") { epoch: Int ->
      NotificationAccessService.capture.beginVerification(epoch)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("renewCapture") { epoch: Int, ticket: Int ->
      NotificationAccessService.capture.renew(epoch, ticket)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stopCapture") { NotificationAccessService.capture.stop() }.runOnQueue(Queues.MAIN)
    AsyncFunction("captureSnapshot") { NotificationAccessService.capture.snapshot().wire() }.runOnQueue(Queues.MAIN)
    AsyncFunction("pendingCaptureEvents") { epoch: Int ->
      NotificationAccessService.capture.pendingEvents(epoch).map { it.wire() }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("acknowledgeCaptureEvent") { epoch: Int, eventId: String ->
      NotificationAccessService.capture.acknowledge(epoch, eventId)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("getStatus") {
      val context = requireNotNull(appContext.reactContext)
      val component = ComponentName(context, NotificationAccessService::class.java)
      val granted = if (Build.VERSION.SDK_INT >= 27) {
        context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(component)
      } else {
        Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
          ?.split(':')?.any { ComponentName.unflattenFromString(it) == component } ?: false
      }
      mapOf("available" to true, "accessGranted" to granted,
        "listenerConnected" to (granted && NotificationAccessService.connected))
    }
    AsyncFunction("openSettings") {
      val activity = appContext.currentActivity
      if (activity == null) false else {
        try {
          activity.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
          true
        } catch (_: android.content.ActivityNotFoundException) { false }
          catch (_: SecurityException) { false }
      }
    }.runOnQueue(Queues.MAIN)
  }
}
