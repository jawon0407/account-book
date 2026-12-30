package com.accountbook.notificationaccess

import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Android/HTTP 구현과 분리한 계약. verify는 세션·기기·동의 세대를 서버에서 모두 대조한다. */
interface BackgroundNotificationTransport {
  fun begin(session:BackgroundCaptureSession,current:()->Boolean):Boolean = verify(session,current)
  fun closePilot(session:BackgroundCaptureSession) {}
  fun verify(session: BackgroundCaptureSession, current: () -> Boolean): Boolean
  fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String
  fun cancel()
}
class BackgroundAuthenticationExpired : Exception("CAPTURE_AUTH_REFRESH_REQUIRED")

/** Run only inference off the capture lane; enqueue the returned continuation on that same capture lane. */
fun interface CaptureEvidenceScheduler {
  /** False means the bounded model lane is busy; no continuation is then scheduled. */
  fun trySchedule(infer: () -> (() -> Unit)): Boolean
}

/**
 * 새 알림 한 건씩 검증→판독→전달한다. 화면 수명에 의존하지 않고 재시작은 항상 명시적이다.
 * 원문 디스크 저장·영속 토큰·자동 재전송은 없다. 새 OS 알림 객체는 최대 8개/5초 동안만 대기한다.
 * @param elapsed OS monotonic 시간 @param wall UTC epoch 시간 @param transport 고정 HTTPS 경계
 */
class BackgroundNotificationEngine(
  private val elapsed: () -> Long, private val wall: () -> Long,
  private val transport: BackgroundNotificationTransport,
  private val syntheticOnly: Boolean,
  private val liveEnabled: Boolean = false,
  private val onStop: () -> Unit = {},
  private val billTarget: SyntheticBillTarget? = null,
  private val scheduleExpiry: ((Long, () -> Unit) -> (() -> Unit))? = null,
  private val dispatchClose: ((() -> Unit) -> Unit) = { it() },
  private val evidenceModel: ((String, () -> Boolean) -> String?)? = null,
  private val evidenceScheduler: CaptureEvidenceScheduler? = null
) {
  private val gate = BackgroundCaptureGate(elapsed)
  private val sourcePolicy = CaptureSourcePolicy(syntheticOnly, evidenceModel != null)
  private var session: BackgroundCaptureSession? = null
  private var pendingStart: BackgroundCaptureSession? = null
  private var startedAt = 0L
  private var runId = UUID.randomUUID().toString()
  @Volatile private var starting = false
  private var inFlight = 0
  @Volatile private var lifecycle = 0L
  private val pilot = liveEnabled && !syntheticOnly
  private var expiresAt = Long.MAX_VALUE
  private var claimed = false
  private var triedSyntheticQwen = false
  private var cancelExpiry: (() -> Unit)? = null
  private class Close(val until:Long) {
    val done=CountDownLatch(1)
    @Volatile var confirmed=false
  }
  private var closing:Close?=null
  private var parsed = 0
  private var unrecognized = 0
  private var stored = 0
  private var reason: String? = null
  // Process memory only. Never keep a notification identifier, payload or exception message here.
  private var stage: String? = null
  private val seen = HashSet<String>()
  private val billReceipts = HashSet<String>()
  private val repairing = HashSet<String>()

  @Synchronized fun connection(value: Boolean) {
    gate.connection(value)
    if (!value && (session != null || starting || stage == null)) stop("listener_disconnected")
  }
  /** UI 요청 시점에 발급한다. 대기 중 중지되면 이 표로 늦게 시작할 수 없다. */
  @Synchronized fun prepareStart(): Long {
    stop()
    val terminal=closing
    if (terminal!=null && !terminal.confirmed && elapsed()<terminal.until) return -1
    closing=null
    val generation = lifecycle
    if (pilot) {
      expiresAt = elapsed() + 600_000L
      setTimer(generation)
    }
    return generation
  }
  private fun setTimer(generation:Long) {
    cancelExpiry?.invoke()
    cancelExpiry = scheduleExpiry?.invoke(maxOf(0,expiresAt-elapsed())) {
      synchronized(this) { if (lifecycle==generation) expireIfDue() }
    }
  }
  // A device may sleep through the timer. Recheck the monotonic deadline on use.
  private fun expireIfDue() {
    if (pilot && elapsed() >= expiresAt) stop(if (claimed) "delivery_unconfirmed" else "pilot_expired")
  }
  /** 호출자는 백그라운드 실행기에 전달한다. 검증 중 중지/재시작되면 늦은 성공을 폐기한다. */
  fun start(value: BackgroundCaptureSession, expected: Long = prepareStart()): Boolean {
    val attempt: Long
    synchronized(this) {
      expireIfDue()
      if (expected != lifecycle || starting || session != null) return false
      if (!syntheticOnly && !liveEnabled) { reason = "unsupported_build"; return false }
      if (pilot != (value.pilotSource != null)) { reason = "authority_unavailable"; return false }
      starting = true; attempt = expected; if (pilot) pendingStart = value
    }
    val deadline = elapsed() + 5000
    val current = { starting && lifecycle == attempt && elapsed() < deadline }
    var authExpired = false
    val verified = try { transport.begin(value, current) }
      catch (_: BackgroundAuthenticationExpired) { authExpired = true; false }
      catch (_: Exception) { false }
    synchronized(this) {
      if (pilot && lifecycle==attempt && value.pilotDeadline<expiresAt) { expiresAt=value.pilotDeadline; setTimer(attempt) }
      expireIfDue()
      if (!current()) {
        if (lifecycle == attempt && starting) stop("authority_unavailable")
        return false
      }
      starting = false
      if (!verified || gate.start(value.collectorVersion, value.consentVersion) < 0) {
        stop(if (authExpired) "auth_refresh_required" else "authority_unavailable"); return false
      }
      pendingStart = null; session = value; startedAt = wall(); runId = UUID.randomUUID().toString()
      stage = "waiting"
      return true
    }
  }
  @Synchronized fun stop(cause: String? = null) {
    val previous=session ?: pendingStart
    val windowEnd=expiresAt
    lifecycle++; starting = false; gate.stop(); session = null; pendingStart = null; inFlight = 0
    cancelExpiry?.invoke(); cancelExpiry = null; expiresAt = Long.MAX_VALUE; claimed = false
    triedSyntheticQwen = false
    seen.clear(); billReceipts.clear(); repairing.clear(); parsed = 0; unrecognized = 0; stored = 0; reason = cause
    if (cause == null) stage = null
    transport.cancel()
    onStop()
    if (pilot && previous!=null) {
      val terminal=Close(windowEnd); closing=terminal
      dispatchClose {
        try { transport.closePilot(previous); terminal.confirmed=true }
        catch (_: Exception) { /* do not acknowledge an unconfirmed close */ }
        finally { terminal.done.countDown() }
      }
    }
  }
  fun stopForUser() {
    val terminal = synchronized(this) { stop(); closing } ?: return
    check(terminal.done.await(2700,TimeUnit.MILLISECONDS) && terminal.confirmed)
  }
  @Synchronized fun snapshot(): Map<String, Any?> {
    expireIfDue()
    val status=closing?.let {
      when { it.done.count>0L -> "pilot_closing"; !it.confirmed -> "pilot_close_unconfirmed"; else -> null }
    } ?: reason
    return mapOf(
    "running" to gate.running(), "parsed" to parsed, "unrecognized" to unrecognized,
    "stored" to stored, "reason" to status, "stage" to stage, "syntheticOnly" to syntheticOnly)
  }

  /** 출처 검사에는 본문을 읽지 않는다. 지원하지 않는 일반 대화/광고 앱은 호출 전 제거할 수 있다. */
  @Synchronized fun accepts(source: String, tag: String?): Boolean = if (syntheticOnly)
    sourcePolicy.accepts(source, tag) &&
      (tag != SyntheticQwenEvidence.TAG || session?.origin == SyntheticQwenEvidence.ORIGIN)
  else pilot && session?.pilotSource == source

  /**
   * @param dispatch 실행할 단일 작업을 OS 스레드에서 분리. 내부에 대기열을 만들지 않는다.
   * @param content 서버 검증이 끝나기 전 절대 호출하지 않는, 길이 제한된 본문 읽기 함수.
   */
  fun receive(key: String, source: String, tag: String?, summary: Boolean, postedAt: Long,
    dispatch: (() -> Unit) -> Unit, content: () -> Pair<String, String>) {
    val value: BackgroundCaptureSession
    val ticket: BackgroundCaptureGate.Ticket
    val receivedAt: Long
    val eventRun: String
    val keyHash: String
    val repairOnly: Boolean
    val windowEnd: Long
    val arrived = elapsed()
    synchronized(this) {
      expireIfDue()
      if (claimed || !accepts(source, tag) || summary || postedAt < startedAt) return
      value = session ?: return
      windowEnd = expiresAt
      ticket = gate.ticket(arrived) ?: return
      keyHash = MessageDigest.getInstance("SHA-256").digest("$key:$postedAt".toByteArray())
        .joinToString("") { "%02x".format(it) }
      repairOnly = keyHash in seen
      if (repairOnly && (keyHash !in billReceipts || inFlight >= 8 || !repairing.add(keyHash))) return
      if (!repairOnly) stage = "received"
      if (inFlight >= 8 || (!repairOnly && seen.size >= 256)) { stop("capacity_reached"); return }
      seen.add(keyHash); inFlight++; receivedAt = wall(); eventRun = runId
    }
    val current = { elapsed() < windowEnd && gate.current(ticket.generation) }
    val mayRead = { elapsed() < windowEnd && gate.permits(ticket, value.collectorVersion, value.consentVersion) }
    // Registration and stop share this monitor: an accepted OS content reference
    // cannot be registered after stop has already cleared the pending references.
    synchronized(this) {
    if (!current()) return
    try { dispatch {
      var authorityChecked = false
      var claimedForInference = false
      var handedOff = false
      fun onFailure(failure: Exception) {
        synchronized(this) {
          if (current()) stop(when {
            failure is BackgroundAuthenticationExpired -> "auth_refresh_required"
            authorityChecked -> "delivery_unconfirmed"
            else -> "authority_unavailable"
          })
        }
      }
      fun release() {
        synchronized(this) {
          expireIfDue()
          if (current() && claimedForInference) stop("delivery_unconfirmed")
          else if (current()) {
            inFlight--
            if (repairOnly) repairing.remove(keyHash)
          }
        }
      }
      fun deliver(result: CashPreview, canCommit: () -> Boolean) {
        synchronized(this) {
          if (!canCommit()) return
          parsed++; stage = "sending"
        }
        val event = CaptureEvent.from(source, result, eventRun, arrived)
        // POST is never retried. Transport may read the same receipt once if response is uncertain.
        val outcome = transport.send(value, event, canCommit)
        synchronized(this) {
          if (!current()) return
          if (outcome == "stored") stage = "stored"
          if (pilot) stop(if (outcome == "stored") "pilot_complete" else outcome)
          else when (outcome) {
            "stored" -> stored++
            "linked", "review", "discarded" -> reason = outcome
            else -> stop(outcome)
          }
        }
      }
      try {
        if (repairOnly) {
          // Only a digest reaches this path; never read the notification a second time.
          try {
            if (mayRead() && transport.verify(value, mayRead)) synchronized(this) {
              if (mayRead()) billTarget?.repair(value.userId,value.deviceId,value.collectorVersion,value.consentVersion,keyHash)
            }
          } catch (_: Exception) { /* no new delivery; a later receipt or foreground can reconcile */ }
          return@dispatch
        }
        if (!mayRead() || !transport.verify(value, mayRead) || !mayRead()) {
          synchronized(this) { if (current()) stop("authority_unavailable") }; return@dispatch
        }
        val ruled: CashPreview?
        var evidence: BankPushEvidence.Input? = null
        authorityChecked = true
        synchronized(this) {
          if (claimed || !mayRead()) return@dispatch
          val (title, body) = content()
          stage = if (title.isBlank() || body.isBlank()) "content_unavailable" else "examined"
          val isolatedQwen = syntheticOnly && value.origin == SyntheticQwenEvidence.ORIGIN && tag == SyntheticQwenEvidence.TAG
          if (!isolatedQwen && syntheticOnly && title == "NH농협카드") {
            try {
              val zone = billTarget?.enabledZone(value.userId, value.deviceId, value.collectorVersion, value.consentVersion)
              if (zone != null && mayRead()) {
                val bill = CardBillParser.parse(title, body, receivedAt, zone)
                if (bill != null && mayRead()) {
                  billTarget.accept(value.userId, value.deviceId, value.collectorVersion, value.consentVersion, keyHash, bill)
                  billReceipts.add(keyHash)
                }
              }
            } catch (_: BillReservationPending) {
              billReceipts.add(keyHash) // committed: redelivery may repair the OS job by digest only
            } catch (_: Exception) {
              // No durable receipt: only a fresh OS delivery may retry the write.
              seen.remove(keyHash)
            }
            return@dispatch
          }
          // Reserved fixtures cannot take the ordinary rule path, even if mislabeled.
          val decision = if (isolatedQwen) CashDecision.Ignore else
            NotificationSourceParser.decide(source, title, body, receivedAt,
              syntheticLayoutTag = if (syntheticOnly) tag else null, allowPaymentDetails = !pilot)
          ruled = when (decision) {
            is CashDecision.Record -> decision.preview
            CashDecision.ReviewFormat -> {
              stage = "format_rejected"
              if (pilot) stop("pilot_format") else unrecognized++
              return@dispatch
            }
            CashDecision.Ignore -> {
              if (evidenceModel == null || receivedAt <= 0 || (syntheticOnly &&
                  (triedSyntheticQwen || value.origin != SyntheticQwenEvidence.ORIGIN))) return@dispatch
              evidence = BankPushEvidence.prepare(source, title, body, isolatedQwen)
              if (evidence == null) {
                if (isolatedQwen) { stage = "format_rejected"; unrecognized++ }
                return@dispatch
              }
              if (syntheticOnly) triedSyntheticQwen = true
              null
            }
          }
          // Existing bank pilot still claims the single receipt before leaving the lock.
          if (pilot) {
            claimed = true
            claimedForInference = ruled == null
          }
        }
        if (ruled != null) {
          deliver(ruled, current)
          return@dispatch
        }
        val candidate = checkNotNull(evidence)
        // The OS object was already consumed inside the original five-second gate.
        val canCommit = { current() && elapsed() - arrived < 20_000L }
        fun infer(): CashPreview? {
          // Model cannot hold the session lock or authorize its own result.
          if (!canCommit()) return null
          return candidate.verified(evidenceModel?.invoke(candidate.prompt, canCommit), receivedAt)
        }
        fun deliverEvidence(verified: CashPreview?) {
          if (!canCommit()) return
          if (verified == null) {
            synchronized(this) {
              if (canCommit()) {
                stage = "format_rejected"
                if (pilot) stop("pilot_format") else unrecognized++
              }
            }
            return
          }
          // The body was already read, but no transaction POST has been attempted.
          val revalidated = try {
            transport.verify(value, canCommit)
          } catch (expired: BackgroundAuthenticationExpired) {
            throw expired
          } catch (_: Exception) {
            false
          }
          if (!revalidated || !canCommit()) {
            synchronized(this) {
              if (current()) {
                stage = "parsed"
                stop("authority_unavailable_after_read")
              }
            }
            return
          }
          deliver(verified, canCommit)
        }
        // The asynchronous lane is restricted to the isolated fixture. Live pilot
        // ordering and its single-claim close behavior remain on the original lane.
        if (syntheticOnly && evidenceScheduler != null) {
          handedOff = evidenceScheduler.trySchedule {
            val answer = runCatching { infer() }
            val resume: () -> Unit = {
              try { if (canCommit()) deliverEvidence(answer.getOrThrow()) }
              catch (failure: Exception) { onFailure(failure) }
              finally { release() }
            }
            resume
          }
          // An older cancelled model can still occupy that one slot briefly.
          // Busy means no candidate, not a failure of this session's authority.
          if (!handedOff) deliverEvidence(null)
        } else {
          deliverEvidence(infer())
        }
      } catch (failure: Exception) {
        onFailure(failure)
      } finally {
        if (!handedOff) release()
      }
    } } catch (_: Exception) { synchronized(this) { if (current()) stop("dispatch_failed") } }
    }
  }
}
