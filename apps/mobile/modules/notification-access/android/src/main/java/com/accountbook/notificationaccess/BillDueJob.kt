package com.accountbook.notificationaccess

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import java.util.UUID

class BillScheduleReceiver: BroadcastReceiver() {
  override fun onReceive(context:Context,intent:Intent) {
    if(intent.action !in setOf(Intent.ACTION_BOOT_COMPLETED,Intent.ACTION_TIME_CHANGED,Intent.ACTION_TIMEZONE_CHANGED)) return
    val pending=goAsync()
    Thread {try {runCatching {CardReminders.reconcile(context,intent.action==Intent.ACTION_TIME_CHANGED)}} finally {pending.finish()}}.start()
  }
}

/** The JS task may only return a verdict for this outstanding run. Pending callbacks
 * are invalidated on stop. It cannot store, refresh or publish from JS. */
class BillDueJob: JobService() {
  companion object {
    private val callbacks=mutableMapOf<String,(String)->Unit>() // main-looper only
    fun resolve(nonce:String,verdict:String) { Handler(Looper.getMainLooper()).post {callbacks.remove(nonce)?.invoke(verdict)} }
  }
  private val main=Handler(Looper.getMainLooper())
  private val stops=mutableMapOf<Int,()->Unit>()
  override fun onStartJob(params:JobParameters):Boolean {
    if(!BuildConfig.SYNTHETIC_CAPTURE_ONLY || !BuildConfig.BACKGROUND_CAPTURE_ENABLED) return false
    CardReminders.initialize(this)
    val key=params.extras.getString("key") ?: return false
    val expected=runCatching {CardReminders.authority(key)}.getOrNull() ?: return false
    val host=(application as? ReactApplication)?.reactHost ?: return false
    val nonce=UUID.randomUUID().toString()
    val timeout=Runnable {resolve(nonce,"unavailable")}
    val listener=object:ReactInstanceEventListener {
      override fun onReactContextInitialized(context:ReactContext) {
        host.removeReactInstanceEventListener(this)
        if(nonce !in callbacks) return
        val data=Arguments.createMap().apply {
          putString("nonce",nonce)
          putString("userId",expected["userId"] as String); putString("deviceId",expected["deviceId"] as String)
          putInt("collectorVersion",expected["collectorVersion"] as Int); putInt("consentVersion",expected["consentVersion"] as Int)
        }
        runCatching {HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("AccountBookBillAuthority",data,30_000L,true))}
          .onFailure {resolve(nonce,"unavailable")}
      }
    }
    stops.remove(params.jobId)?.invoke()
    stops[params.jobId]={ callbacks.remove(nonce);host.removeReactInstanceEventListener(listener);main.removeCallbacks(timeout) }
    callbacks[nonce]={verdict->
      stops.remove(params.jobId)?.invoke()
      try {runCatching {CardReminders.finish(key,expected,verdict)}} finally {jobFinished(params,false)}
    }
    main.postDelayed(timeout,35_000)
    host.addReactInstanceEventListener(listener)
    val current=host.currentReactContext
    if(current!=null) listener.onReactContextInitialized(current) else runCatching {host.start()}.onFailure {resolve(nonce,"unavailable")}
    return true
  }
  override fun onStopJob(params:JobParameters):Boolean {stops.remove(params.jobId)?.invoke();return false}
  override fun onDestroy(){stops.values.toList().forEach {it()};stops.clear();super.onDestroy()}
}
