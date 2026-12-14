package com.accountbook.probe

import android.app.job.*
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.*
import com.facebook.react.jstasks.*
import java.io.File

class AuthorityJob : JobService() {
  companion object { internal var complete: ((String,String) -> Unit)? = null }
  private val host get() = (application as ProbeApp).reactHost
  private val handler = Handler(Looper.getMainLooper())
  private var running = false
  private var listener: ReactInstanceEventListener? = null
  private fun clear() {
    listener?.let { host.removeReactInstanceEventListener(it) }
    listener = null
    handler.removeCallbacksAndMessages(null)
    complete = null
    running = false
  }
  override fun onStartJob(params: JobParameters): Boolean {
    clear()
    val nonce = params.extras.getString("nonce") ?: return false
    val inputs = getSharedPreferences("fixture",0).all
    if (inputs["nonce"] != nonce) return false
    val seed = inputs["mode"] == "seed"
    running = true
    complete = { key, result ->
      if (nonce == key && (result in setOf("allowed","unavailable","revoked","timeout","runtime-error") ||
        (inputs["mode"]=="diagnose" && result.matches(Regex("diag:[a-z-]{1,32}"))) ||
        (seed && result.matches(Regex("seeded:[0-9a-f]{64}"))))) {
        File(filesDir,"proof").writeText("$nonce $result")
        clear()
        jobFinished(params,false)
      }
    }
    handler.postDelayed({
      complete?.invoke(nonce,"timeout")
      endFixtureProcess()
    }, 40_000)
    val ready = object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        if (listener !== this) return
        host.removeReactInstanceEventListener(this)
        listener = null
        val data = Arguments.createMap().apply {
          putString("nonce",nonce); putBoolean("seed",seed)
          putBoolean("diagnose",inputs["mode"]=="diagnose")
          putString("userId",inputs["user"] as String); putString("deviceId",inputs["device"] as String)
        }
        HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("ReminderAuthorityProbe", data, 35_000L, false))
      }
    }
    listener = ready
    host.addReactInstanceEventListener(ready)
    val current = host.currentReactContext
    if (current != null) ready.onReactContextInitialized(current) else host.start()
    return true
  }
  // This process belongs exclusively to the UI-less synthetic probe. JS timeout
  // alone cannot cancel an in-flight SecureStore write. Never apply to the real app.
  private fun endFixtureProcess() {
    check(packageName == "com.accountbook.dev.reminderprobe")
    clear()
    android.os.Process.killProcess(android.os.Process.myPid())
  }
  override fun onStopJob(params: JobParameters): Boolean { if (running) endFixtureProcess(); return false }
  override fun onDestroy() { if (running) endFixtureProcess(); super.onDestroy() }
}
