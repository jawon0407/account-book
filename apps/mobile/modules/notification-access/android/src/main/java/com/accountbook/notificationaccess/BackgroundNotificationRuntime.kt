package com.accountbook.notificationaccess

import android.content.Context
import android.os.SystemClock
import java.util.Timer
import java.util.TimerTask
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.function.BooleanSupplier

/** OS 객체의 수명을 제한하는 실행 어댑터. 앱 프로세스가 종료되면 자격/대기열 모두 사라진다. */
object BackgroundNotificationRuntime {
  private val fixtureInferenceEnabled = BuildConfig.SYNTHETIC_QWEN_ENABLED && BuildConfig.SYNTHETIC_CAPTURE_ONLY &&
    !BuildConfig.LIVE_CAPTURE_ENABLED && BuildConfig.CAPTURE_API_ORIGIN == SyntheticQwenEvidence.ORIGIN
  @Volatile private var fixtureContext: Context? = null
  fun initialize(context: Context) {
    if (fixtureInferenceEnabled) fixtureContext = context.applicationContext
  }
  private val worker = Executors.newSingleThreadExecutor()
  // No inference backlog. HTTP validation and POSTs still go through worker, never this executor.
  private val modelLane = if (fixtureInferenceEnabled) {
    ThreadPoolExecutor(0, 1, 10L, TimeUnit.SECONDS, SynchronousQueue<Runnable>())
  } else null
  private val closer = Executors.newSingleThreadExecutor()
  private val expiry = Timer("notification-expiry", true)
  private val pendingReads = java.util.Collections.synchronizedSet(
    HashSet<AtomicReference<(() -> Pair<String, String>)?>>()
  )
  val engine = BackgroundNotificationEngine({ SystemClock.elapsedRealtime() }, { System.currentTimeMillis() },
    BackgroundHttpsTransport(pilot=BuildConfig.LIVE_CAPTURE_ENABLED,elapsed=SystemClock::elapsedRealtime), BuildConfig.SYNTHETIC_CAPTURE_ONLY, BuildConfig.LIVE_CAPTURE_ENABLED,
    { synchronized(pendingReads) { pendingReads.forEach { it.set(null) }; pendingReads.clear() } }, CardReminders,
    { delay, action ->
      val task = object : TimerTask() { override fun run() = action() }
      expiry.schedule(task, delay)
      val cancel: () -> Unit = { task.cancel(); expiry.purge(); Unit }
      cancel
    }, { task -> closer.execute(task) },
    evidenceModel = if (fixtureInferenceEnabled) {
      { prompt, current -> fixtureContext?.let { SyntheticQwenModel.infer(it, prompt, BooleanSupplier { current() }) } }
    } else null,
    evidenceScheduler = modelLane?.let { lane ->
      CaptureEvidenceScheduler { infer ->
        try {
          lane.execute {
            val resume = infer()
            worker.execute { resume() }
          }
          true
        } catch (_: RejectedExecutionException) { false }
      }
    })
  /** @param read OS 콜백이 제공한 본문 읽기. 최대 5초 후 참조 자체를 폐기한다. */
  fun receive(key: String, source: String, tag: String?, summary: Boolean, postedAt: Long,
    read: () -> Pair<String, String>) {
    if (!BuildConfig.BACKGROUND_CAPTURE_ENABLED || !engine.accepts(source, tag)) return
    val expiresAt = SystemClock.elapsedRealtime() + 5000
    val pending = AtomicReference<(() -> Pair<String, String>)?>(read)
    var dispatched = false
    engine.receive(key, source, tag, summary, postedAt, { task ->
      dispatched = true
      pendingReads.add(pending)
      val expiryTask = object : TimerTask() { override fun run() { pending.set(null); pendingReads.remove(pending) } }
      expiry.schedule(expiryTask, maxOf(0L, expiresAt - SystemClock.elapsedRealtime()))
      worker.execute {
        try { task() } finally {
          pending.set(null); pendingReads.remove(pending); expiryTask.cancel(); expiry.purge()
        }
      }
    }) { pending.getAndSet(null)?.invoke() ?: ("" to "") }
    // Rejected/duplicate events must not retain OS content or schedule expiry work.
    if (!dispatched) pending.set(null)
  }
}
