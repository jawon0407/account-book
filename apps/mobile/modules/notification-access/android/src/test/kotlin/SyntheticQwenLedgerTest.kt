package com.accountbook.notificationaccess

import java.io.File
import java.util.Base64

private const val title = "합성 정산 확인"
private const val body = "처리상태: 완료\n거래구분: 출금\n거래금액: 2,340원\n거래상대: 모의하늘상점\n잔액: 93,000원\n수수료: 90원"
private const val exact = "거래구분: 출금\n거래금액: 2,340원\n거래상대: 모의하늘상점"
private const val tag = "account-book-test-qwen-ledger"
private const val origin = "https://localhost:3419"
private const val standardTag = "account-book-test-bank-transfer"
private const val statement = "계좌 거래 완료"

private class Run(private val host: String = origin,
  private val bankSource: String? = null,
  scheduler: CaptureEvidenceScheduler? = null,
  private val reply: (String, Run) -> String? = { _, _ -> exact }) {
  val records = mutableListOf<CaptureEvent>()
  var now = 100L
  var authority = true
  var verificationFailure: Exception? = null
  var reads = 0
  var calls = 0
  private val wall = 1793757600000L
  private val session = BackgroundCaptureSession.create(host, "A".repeat(43),
    "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", 1, 1, host, bankSource)
  private val transport = object : BackgroundNotificationTransport {
    override fun verify(session: BackgroundCaptureSession, current: () -> Boolean): Boolean {
      verificationFailure?.let { throw it }
      return authority && current()
    }
    override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
      check(current()); records.add(event); return "stored"
    }
    override fun cancel() = Unit
  }
  val engine = BackgroundNotificationEngine({ now }, { wall }, transport, syntheticOnly = bankSource == null,
    liveEnabled = bankSource != null,
    evidenceModel = { prompt, current ->
      check(current()); calls++
      check(!prompt.contains("잔액") && !prompt.contains("수수료") && !prompt.contains("합성 정산 확인"))
      reply(prompt, this)
    }, evidenceScheduler = scheduler)
  init {
    engine.connection(true)
    restart()
  }
  fun restart() = check(engine.start(session))
  fun receive(key: String = "same", source: String = "com.android.shell",
    notificationTag: String = tag, headline: String = title, message: String = body,
    dispatch: (() -> Unit) -> Unit = { it() }) {
    engine.receive(key, source, notificationTag, false, wall, dispatch) { reads++; headline to message }
  }
}

private fun checkOne(records: List<CaptureEvent>) {
  val row = records.single()
  check(row.sourceApp == "com.android.shell" && row.parserVersion == "financial-message-v1")
  check(row.amount == 2340L && row.direction == "expense" && row.counterpartyName == "모의하늘상점")
  check(row.accountSuffix == null && row.localTime.isEmpty())
}

fun checkSyntheticQwenLedger() {
  checkBankRouting()
  checkAuthorityGap()
  checkRulesDoNotWaitForModel()
  checkAsyncEvidenceCannotOutliveAuthority()
  checkBusyModelAndLateErrorKeepRuleLaneAvailable()
  check(NotificationSourceParser.decide("com.android.shell", title, body, 1793757600000L) == CashDecision.Ignore)
  val positive = Run()
  positive.receive(); positive.receive(); positive.receive("new-id")
  checkOne(positive.records)
  check(positive.calls == 1 && positive.engine.snapshot()["stored"] == 1)

  for (answer in listOf(null, exact.replace("2,340원", "93,000원"),
    exact.replace("출금", "입금"), exact + "\n거래금액: 2,340원", exact + "\n잔액: 2,340원")) {
    val case = Run { _, _ -> answer }
    case.receive()
    check(case.calls == 1 && case.records.isEmpty())
  }
  val partyMissing = Run { _, _ -> exact.replace("모의하늘상점", "모의다른상점") }
  partyMissing.receive()
  check(partyMissing.records.single().counterpartyName == null)
  val denied = Run()
  denied.receive(source = "com.kbstar.kbbank"); denied.receive(source = "com.kakao.talk")
  check(denied.reads == 0 && denied.calls == 0)
  val wrongOrigin = Run(host = "https://localhost:3000")
  wrongOrigin.receive()
  check(wrongOrigin.reads == 0 && wrongOrigin.calls == 0)
  val wrongTitle = Run()
  wrongTitle.receive(headline = "계좌 알림")
  check(wrongTitle.calls == 0 && wrongTitle.records.isEmpty())
  val mislabeledRule = Run()
  mislabeledRule.receive(headline = "4,900원 출금", message = "내 토스뱅크 통장 → 가상상점")
  check(mislabeledRule.calls == 0 && mislabeledRule.records.isEmpty()) {
    "A reserved Qwen tag must not deliver an ordinary synthetic transaction through the rule branch"
  }
  val stopped = Run { _, attempt -> attempt.engine.stop(); exact }
  stopped.receive()
  check(stopped.calls == 1 && stopped.records.isEmpty())
  val revoked = Run { _, attempt -> attempt.authority = false; exact }
  revoked.receive()
  check(revoked.calls == 1 && revoked.records.isEmpty())
  val expired = Run { _, attempt -> attempt.now += 20_000L; exact }
  expired.receive()
  check(expired.calls == 1 && expired.records.isEmpty())
  val known = Run { _, _ -> error("ordinary deterministic rule attempted Qwen") }
  known.receive(notificationTag = "account-book-test-kb-layout-C01",
    headline = "출금 4,900원", message = "모의상점 오픈뱅킹출금 4,900원")
  check(known.calls == 0 && known.records.single().amount == 4900L)
  println("PASS: synthetic Qwen receipt gates, original evidence, revocation, deadline, and legacy rule")
}

private fun checkAuthorityGap() {
  val kb = "com.kbstar.kbbank"
  for (failure in listOf(null, java.io.IOException("unavailable"))) {
    fun deny(run: Run) {
      run.authority = false
      run.verificationFailure = failure
    }
    val before = Run(bankSource = kb)
    deny(before)
    before.receive(source = kb, headline = statement)
    check(before.reads == 0 && before.calls == 0 && before.records.isEmpty())
    check(before.engine.snapshot()["reason"] == "authority_unavailable" && before.engine.snapshot()["stage"] == "received")

    val after = Run(bankSource = kb) { _, run -> deny(run); exact }
    after.receive(source = kb, headline = statement)
    check(after.reads == 1 && after.calls == 1 && after.records.isEmpty())
    val status = after.engine.snapshot()
    check(status["reason"] == "authority_unavailable_after_read" && status["stage"] == "parsed" && status["running"] == false) {
      "Expected a post-read, pre-send stop; got ${status["reason"]} at ${status["stage"]}"
    }
  }
  val expired = Run { _, run -> run.verificationFailure = BackgroundAuthenticationExpired(); exact }
  expired.receive()
  check(expired.calls == 1 && expired.records.isEmpty() && expired.engine.snapshot()["reason"] == "auth_refresh_required")
}

private fun checkRulesDoNotWaitForModel() {
  val ingress = ArrayDeque<() -> Unit>()
  val model = ArrayDeque<() -> (() -> Unit)>()
  val dispatch: (() -> Unit) -> Unit = { ingress.addLast(it) }
  val run = Run(scheduler = CaptureEvidenceScheduler { model.addLast(it); true }) { _, attempt ->
    attempt.now += 1_000L
    attempt.receive(key = "rule-while-qwen", notificationTag = "account-book-test-kb-layout-C01",
      headline = "출금 4,900원", message = "모의상점 오픈뱅킹출금 4,900원", dispatch = dispatch)
    ingress.removeFirst().invoke()
    check(attempt.records.single().amount == 4_900L) { "Known rule must finish before the model responds" }
    attempt.now += 5_001L
    exact
  }
  run.receive(key = "slow-qwen", dispatch = dispatch)
  ingress.removeFirst().invoke()
  check(model.size == 1 && run.records.isEmpty())
  val resume = model.removeFirst().invoke()
  check(run.records.size == 1) { "Model lane must not access the transport" }
  dispatch(resume)
  ingress.removeFirst().invoke()
  check(run.calls == 1)
  check(run.records.map { it.amount }.sorted() == listOf(2_340L, 4_900L)) {
    "A rule arriving during model inference did not survive the unchanged body deadline: " +
      "reads=${run.reads}, receipts=${run.records.size}, stopReason=${run.engine.snapshot()["reason"]}"
  }
  check(run.engine.snapshot()["running"] == true && run.engine.snapshot()["stored"] == 2)
}

private fun checkAsyncEvidenceCannotOutliveAuthority() {
  for (revoke in listOf<(Run) -> Unit>({ it.authority = false }, { it.engine.connection(false) },
      { it.engine.stop() }, { it.now += 20_000L })) {
    val model = ArrayDeque<() -> (() -> Unit)>()
    val run = Run(scheduler = CaptureEvidenceScheduler { model.addLast(it); true })
    run.receive()
    val resume = model.removeFirst().invoke()
    check(run.calls == 1 && run.records.isEmpty())
    revoke(run)
    resume()
    check(run.records.isEmpty())
  }
  val old = ArrayDeque<() -> (() -> Unit)>()
  val run = Run(scheduler = CaptureEvidenceScheduler { old.addLast(it); true })
  run.receive()
  val resumeOld = old.removeFirst().invoke()
  run.restart()
  run.receive(key = "new-rule", notificationTag = "account-book-test-kb-layout-C01",
    headline = "출금 4,900원", message = "모의상점 오픈뱅킹출금 4,900원")
  resumeOld()
  check(run.records.single().amount == 4_900L && run.engine.snapshot()["running"] == true &&
    run.engine.snapshot()["stored"] == 1)
}

private fun checkBusyModelAndLateErrorKeepRuleLaneAvailable() {
  val busy = Run(scheduler = CaptureEvidenceScheduler { false }) { _, _ ->
    error("A busy model must not start another inference")
  }
  busy.receive()
  check(busy.records.isEmpty() && busy.calls == 0 && busy.engine.snapshot()["running"] == true)
  busy.receive(key = "rule-after-busy", notificationTag = "account-book-test-kb-layout-C01",
    headline = "출금 4,900원", message = "모의상점 오픈뱅킹출금 4,900원")
  check(busy.records.single().amount == 4_900L)

  val model = ArrayDeque<() -> (() -> Unit)>()
  val late = Run(scheduler = CaptureEvidenceScheduler { model.addLast(it); true }) { _, _ ->
    throw IllegalStateException("Synthetic model error")
  }
  late.receive()
  val resume = model.removeFirst().invoke()
  late.now += 20_000L
  resume()
  check(late.calls == 1 && late.records.isEmpty() && late.engine.snapshot()["running"] == true)
  late.receive(key = "rule-after-late-error", notificationTag = "account-book-test-kb-layout-C01",
    headline = "출금 4,900원", message = "모의상점 오픈뱅킹출금 4,900원")
  check(late.records.single().amount == 4_900L)
}

private fun checkBankRouting() {
  val bank = Run()
  repeat(2) { bank.receive(notificationTag = standardTag, headline = statement) }
  check(bank.calls == 1) { "An unfamiliar completed transfer never reached the model on the ordinary capture path" }
  checkOne(bank.records)
  val known = Run { _, _ -> error("A rule result must never trigger a second opinion") }
  known.receive(notificationTag = standardTag, headline = "4,900원 출금", message = "내 토스뱅크 통장 → 가상상점")
  check(known.calls == 0 && known.records.single().amount == 4900L)
  val kb = "com.kbstar.kbbank"
  val variant = "거래처: 가상서점\n처리금액: 6,730원\n입출금구분: 입금"
  val pilot = Run(bankSource = kb) { prompt, _ ->
    check(prompt.endsWith(variant))
    variant
  }
  pilot.receive(source = kb, headline = statement, message = "처리상태: 완료\n$variant\n수수료: 80원")
  val receipt = pilot.records.single()
  check(pilot.calls == 1 && receipt.amount == 6730L && receipt.direction == "income")
  check(receipt.sourceApp == kb && receipt.parserVersion == "kb-v1" && receipt.counterpartyName == "가상서점")
  check(pilot.engine.snapshot()["reason"] == "pilot_complete")

  for (source in listOf("com.kakao.talk", "com.android.mms", "unknown", "viva.republica.toss")) {
    val denied = Run(bankSource = kb)
    denied.receive(source = source, headline = statement)
    check(denied.reads == 0 && denied.calls == 0 && denied.records.isEmpty())
  }
  for (invalid in listOf(body.replace("완료", "예정"), body.replace("완료", "취소"),
    body.replace("모의하늘상점", "홍길동"), body.replace("모의하늘상점", "모의"),
    body.replace("모의하늘상점", "광고"), body + "\n인증번호: 123456", body + "\n처리금액: 400원",
    body.replace("거래금액: 2,340원\n", ""), body.replace("출금", "입금 또는 출금"))) {
    val rejected = Run()
    rejected.receive(notificationTag = standardTag, headline = statement, message = invalid)
    check(rejected.calls == 0 && rejected.records.isEmpty())
  }
  for (invalid in listOf(exact.replace("2,340", "93,000"), exact.replace("2,340", "90"),
    exact.replace("출금", "입금"), exact.replace("거래금액", "처리금액"), null)) {
    val rejected = Run { _, _ -> invalid }
    rejected.receive(notificationTag = standardTag, headline = statement)
    check(rejected.calls == 1 && rejected.records.isEmpty())
  }
  for (cancel in listOf<(Run) -> Unit>({ it.authority = false }, { it.engine.stop() },
      { it.engine.connection(false) }, { it.now += 20_000L })) {
    val stale = Run(bankSource = kb) { _, attempt -> cancel(attempt); exact }
    stale.receive(source = kb, headline = statement)
    check(stale.calls == 1 && stale.records.isEmpty() && stale.engine.snapshot()["running"] == false)
  }
  println("PASS: rule-first bank routing, restricted fallback, quote validation, replay and cancellation")
}

/** Model is a separate host process. This JVM produces the real app serializer's request, not an expected fixture. */
object SyntheticQwenLedgerReplay {
  @JvmStatic fun main(args: Array<String>) {
    check(args.size == 1)
    val run = Run { prompt, _ ->
      println("SYNTHETIC_PROMPT " + Base64.getEncoder().encodeToString(prompt.toByteArray(Charsets.UTF_8)))
      val raw = checkNotNull(readLine())
      check(raw.length <= 8192)
      Base64.getDecoder().decode(raw).toString(Charsets.UTF_8)
    }
    repeat(2) { run.receive(notificationTag = standardTag, headline = statement) }
    check(run.calls == 1)
    checkOne(run.records)
    val wire = captureSyntheticPost(run.records.single())
    File(args.single()).writeText(wire.toString(), Charsets.UTF_8)
    println("PASS: native synthetic Qwen path yielded exactly one serialized transaction")
  }
}
