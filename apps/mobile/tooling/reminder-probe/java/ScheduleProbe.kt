package com.accountbook.probe

import android.app.Activity
import android.app.Instrumentation
import android.app.job.*
import android.content.ComponentName
import android.os.Bundle
import android.os.PersistableBundle
import java.io.File
import java.util.UUID

// Only android instrumentation (ADB) can schedule this fixture; no exported receiver.
class ScheduleProbe : Instrumentation() {
  override fun onCreate(arguments: Bundle) {
    super.onCreate(arguments)
    val ctx = targetContext
    check(ctx.packageName == "com.accountbook.dev.reminderprobe")
    val mode = arguments.getString("mode")
    require(mode in setOf("seed","check","diagnose"))
    val user = UUID.fromString(arguments.getString("user")).toString()
    val device = UUID.fromString(arguments.getString("device")).toString()
    val nonce = UUID.randomUUID().toString()
    val prefs = ctx.getSharedPreferences("fixture", 0)
    check(prefs.edit().clear().putString("nonce",nonce).putString("mode", mode).putString("user",user).putString("device",device).commit())
    File(ctx.filesDir, "proof").delete()
    val job = JobInfo.Builder(7341, ComponentName(ctx, AuthorityJob::class.java))
      .setMinimumLatency(600_000).setExtras(PersistableBundle().apply {putString("nonce",nonce)}).build()
    check(ctx.getSystemService(JobScheduler::class.java).schedule(job) == JobScheduler.RESULT_SUCCESS)
    finish(Activity.RESULT_OK, Bundle().apply { putString("nonce",nonce) })
  }
}
