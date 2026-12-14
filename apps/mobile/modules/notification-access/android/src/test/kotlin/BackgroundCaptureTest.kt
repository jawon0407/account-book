package com.accountbook.notificationaccess

/** 합성 입력만 쓰는 네이티브 실행 경계 시험. 실제 알림·네트워크·토큰 저장소에는 접근하지 않는다. */
fun checkBackgroundCapture() {
  var now = 100L
  val wall = 1793757600000L
  val session = BackgroundCaptureSession.create("https://localhost:3000", "A".repeat(43),
    "123e4567-e89b-42d3-a456-426614174001", "123e4567-e89b-42d3-a456-426614174002", 1, 2, "https://localhost:3000")
  fun bankSession(source: String) =
    BackgroundCaptureSession.create(session.origin, session.token, session.userId, session.deviceId, 1, 2, session.origin, source)
  val kbSession = bankSession("com.kbstar.kbbank")
  check(!session.toString().contains(session.token))
  listOf("http://localhost:3000", "https://evil.test", "https://localhost:3000/path").forEach {
    check(runCatching { BackgroundCaptureSession.create(it, session.token, session.userId, session.deviceId, 1, 2, "https://localhost:3000") }.isFailure)
  }
  var valid = true
  val events = mutableListOf<CaptureEvent>()
  var result = "stored"
  var verifyHook: (() -> Unit)? = null
  val transport = object : BackgroundNotificationTransport {
    override fun verify(session: BackgroundCaptureSession, current: () -> Boolean): Boolean {
      verifyHook?.invoke(); return valid && current()
    }
    override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
      check(current()); events.add(event); return result
    }
    override fun cancel() {}
  }
  val engine = BackgroundNotificationEngine({ now }, { wall }, transport, syntheticOnly = true)
  check(!engine.start(session))
  engine.connection(true)
  val cancelledStart = engine.prepareStart()
  engine.stop()
  check(!engine.start(session, cancelledStart))
  val olderStart = engine.prepareStart()
  val newerStart = engine.prepareStart()
  check(engine.start(session, newerStart))
  check(!engine.start(session, olderStart) && engine.snapshot()["running"] == true)
  check(!engine.start(session, newerStart) && engine.snapshot()["running"] == true)
  engine.stop()
  check(engine.start(session))
  var reads = 0
  val tasks = mutableListOf<() -> Unit>()
  // A review hint is not a ledger event; approval guidance is neither.
  listOf("19,800원 결제" to "체크카드 안내", "출금 1,000원" to "형식이 달라진 본문")
    .forEachIndexed { index, sample ->
      engine.receive("decision-$index", "com.android.shell", "account-book-test-format", false, wall, { it() }) { sample }
    }
  check(events.isEmpty() && engine.snapshot()["unrecognized"] == 1 && engine.snapshot()["stored"] == 0)
  val body = "가*나 2026/11/04 10:00 123456-**-***789 가상상점\n체크카드출금 19,800 잔액230,121"
  fun post(key: String, source: String = "com.android.shell", summary: Boolean = false) {
    engine.receive(key, source, "account-book-test-$key", summary, wall, { tasks.add(it) }) {
      reads++; "출금 19,800원" to body
    }
  }
  post("real", "com.kbstar.kbbank")
  post("summary", summary = true)
  check(tasks.isEmpty() && reads == 0)
  post("first"); post("first")
  check(tasks.size == 1 && reads == 0)
  tasks.removeAt(0).invoke()
  check(reads == 1 && events.size == 1 && engine.snapshot()["stored"] == 1)
  check(events[0].sourceApp == "com.android.shell" && events[0].accountSuffix == "789")
  post("second"); engine.stop(); tasks.removeAt(0).invoke()
  check(reads == 1 && events.size == 1)
  check(engine.start(session))
  post("expired"); now += 5000; tasks.removeAt(0).invoke()
  check(reads == 1 && engine.snapshot()["running"] == false)
  check(engine.start(session))
  post("revoked"); valid = false; tasks.removeAt(0).invoke()
  check(reads == 1 && engine.snapshot()["running"] == false)
  valid = true; check(engine.start(session))
  post("disconnect"); engine.connection(false); engine.connection(true); tasks.removeAt(0).invoke()
  check(reads == 1 && engine.snapshot()["running"] == false)
  check(engine.start(session))
  post("late-validation"); verifyHook = { engine.stop() }; tasks.removeAt(0).invoke(); verifyHook = null
  check(reads == 1 && events.size == 1)
  check(engine.start(session))
  result = "delivery_unconfirmed"; post("uncertain"); tasks.removeAt(0).invoke()
  check(events.size == 2 && engine.snapshot()["reason"] == "delivery_unconfirmed")
  post("after-failure"); check(tasks.isEmpty())
  result = "stored"; check(engine.start(session))
  repeat(9) { post("overflow-$it") }
  tasks.forEach { it() }; tasks.clear()
  check(events.size == 2 && engine.snapshot()["reason"] == "capacity_reached")
  val disabled = BackgroundNotificationEngine({now}, {wall}, transport, syntheticOnly = false)
  disabled.connection(true); check(!disabled.start(session))
  check(!disabled.accepts("com.kbstar.kbbank", null))
  val live = BackgroundNotificationEngine({now}, {wall}, transport, syntheticOnly = false, liveEnabled = true)
  check(!live.accepts("com.kbstar.kbbank", null))
  live.connection(true); check(!live.start(session)); check(live.start(kbSession))
  check(live.accepts("com.kbstar.kbbank", null))
  for (other in listOf("viva.republica.toss","com.kakaobank.channel","com.kakao.talk","com.google.android.apps.messaging")) {
    live.receive("excluded", other, null, false, wall, { error("unapproved source queued: $other") }) {
      error("unapproved source read")
    }
    check(!live.accepts(other, null)) { "unapproved source accepted: $other" }
  }
  check(!live.accepts("com.android.shell", "account-book-test-live"))
  // The synthetic ledger must use the KB layout without claiming the OS sender was KB.
  val captured = mutableListOf<CaptureEvent>()
  val fixtures = BackgroundNotificationEngine({ now }, { wall }, object : BackgroundNotificationTransport by transport {
    override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
      check(current()); captured.add(event); return "stored"
    }
  }, syntheticOnly = true)
  fixtures.connection(true); check(fixtures.start(session))
  for (tag in listOf("account-book-test-ordinary", "account-book-test-kb-layout-C01")) {
    fixtures.receive(tag, "com.android.shell", tag, false, wall, { it() }) {
      "출금 4,900원" to "모의상점 오픈뱅킹출금 4,900원"
    }
    if (tag == "account-book-test-ordinary") check(captured.isEmpty()) { "Ordinary test tag selected the KB layout" }
  }
  check(captured.singleOrNull()?.let { it.sourceApp == "com.android.shell" && it.parserVersion == "kb-v1" &&
    it.direction == "expense" && it.amount == 4900L && it.counterpartyName == "모의상점" } == true) {
    "Tagged synthetic KB compact withdrawal must deliver one exact counterparty with unchanged shell provenance"
  }
  val available = "출금가능잔액 91,000원"
  val debitTitle = "출금 4,900원"
  val bankTitle = "KB스타뱅킹"
  val debitRow = "모의상점 오픈뱅킹출금 4,900원"
  val balanceCases = listOf(
    Triple("compact", debitTitle, "$debitRow $available"),
    Triple("generic-ordinary-balance", bankTitle, "$debitRow 잔액 91,000원"),
    Triple("generic-compact", bankTitle, "$debitRow $available"),
    Triple("generic-method-without-unit", bankTitle, "오픈뱅킹출금 4,900 $available"),
    Triple("completed", bankTitle, "4,900원이 출금되었습니다.\n$available"),
    Triple("zero-balance", bankTitle, "오픈뱅킹출금 4,900원 완료\r\n출금가능잔액: 0원"),
    Triple("balance-first", bankTitle, "$available\n오픈뱅킹출금 4,900원 완료"),
    Triple("balance-only", bankTitle, available),
    Triple("completion-without-amount", bankTitle, "출금 완료\n$available"),
    Triple("title-and-balance-only", debitTitle, available),
    Triple("scheduled", debitTitle, "출금 예정 4,900원\n$available"),
    Triple("ordinary-possible", bankTitle, "4,900원 출금 가능\n$available"),
    Triple("limit", debitTitle, "$debitRow\n출금 한도 안내\n$available"),
    Triple("failed", debitTitle, "$debitRow\n처리 실패\n$available"),
    Triple("conflict-amount", "출금 9,900원", "$debitRow\n$available"),
    Triple("conflict-direction", "입금 4,900원", "$debitRow\n$available"),
    Triple("two-movements", debitTitle, "출금 4,900원\n$debitRow\n$available"),
    Triple("malformed-balance", debitTitle, "$debitRow\n출금가능잔액 9,10원"),
    Triple("foreign-balance", debitTitle, "$debitRow\n출금가능잔액 91 USD"),
    Triple("conditional", bankTitle, "출금 4,900원인 경우\n$available"),
    Triple("conditional-explicit-title", debitTitle, "출금 4,900원인 경우\n$available"),
    Triple("merchant-with-conditional-word", debitTitle, "모의경우상점 오픈뱅킹출금 4,900원 $available")
  )
  val expectedParties = mapOf("compact" to "모의상점", "completed" to null, "zero-balance" to null,
    "balance-first" to null, "title-and-balance-only" to null, "generic-ordinary-balance" to null,
    "generic-compact" to null, "generic-method-without-unit" to null,
    "merchant-with-conditional-word" to "모의경우상점")
  val failedBalanceCases = mutableListOf<String>()
  for ((id, title, text) in balanceCases) {
    val before = captured.size
    fixtures.receive("availability-$id", "com.android.shell", "account-book-test-kb-layout-C01", false, wall, { it() }) { title to text }
    val newEvents = captured.drop(before)
    val ok = if (id in expectedParties) newEvents.singleOrNull()?.let { it.amount == 4900L &&
      it.direction == "expense" && it.counterpartyName == expectedParties[id] && it.sourceApp == "com.android.shell" } == true
      else newEvents.isEmpty()
    if (!ok) failedBalanceCases.add(id)
  }
  check(failedBalanceCases.isEmpty()) { "KB available balance: ${failedBalanceCases.joinToString()}" }
  check(!live.accepts("com.kakao.talk", null))
  var liveReads = 0
  fun livePost(key: String) = live.receive(key, "com.kbstar.kbbank", null, false, wall, { tasks.add(it) }) {
    liveReads++; "출금 19,800원" to body
  }
  val beforePilot = events.size
  live.receive("first", "com.kbstar.kbbank", null, false, wall, { tasks.add(it) }) {
    liveReads++; "입금 5,000원" to "타행입금 5,000원"
  }
  livePost("second")
  tasks.forEach { it() }; tasks.clear()
  check(liveReads == 1 && events.size == beforePilot + 1 && live.snapshot()["reason"] == "pilot_complete")
  check(events.last().amount == 5000L && events.last().direction == "income" &&
    events.last().counterpartyName == null && events.last().accountSuffix == null)
  check(live.snapshot()["stage"] == "stored") { "Successful pilot stop lost the confirmed storage checkpoint" }
  check(live.snapshot()["running"] == false)
  check(live.start(kbSession)); now += 599999; livePost("just-before"); now++
  tasks.forEach { it() }; tasks.clear()
  check(liveReads == 1 && live.snapshot()["reason"] == "pilot_expired")
  check(live.start(kbSession)); now += 599999; livePost("slow-auth")
  verifyHook = { now++ }; tasks.forEach { it() }; tasks.clear(); verifyHook = null
  check(liveReads == 1 && live.snapshot()["reason"] == "pilot_expired")
  check(live.start(kbSession)); result = "delivery_unconfirmed"; livePost("uncertain"); livePost("queued")
  tasks.forEach { it() }; tasks.clear()
  check(liveReads == 2 && events.size == beforePilot + 2 && live.snapshot()["reason"] == "delivery_unconfirmed")
  val stalePreparation = live.prepareStart(); now += 600000
  check(!live.start(kbSession, stalePreparation))
  check(live.start(kbSession))
  live.receive("unrecognized-cash","com.kbstar.kbbank",null,false,wall,{ it() }) { "출금 1,000원" to "전자금융출금 2,000원" }
  livePost("after-unrecognized"); check(tasks.isEmpty() && live.snapshot()["reason"] == "pilot_format")
  check(live.snapshot()["stage"] == "format_rejected")
  live.connection(false); live.connection(true)
  check(live.snapshot()["stage"] == "format_rejected" && live.snapshot()["reason"] == "pilot_format")
  check(live.start(kbSession) && live.snapshot()["stage"] == "waiting")
  live.receive("not-kb", "viva.republica.toss", null, false, wall, { error("disallowed") }) { error("disallowed") }
  check(live.snapshot()["stage"] == "waiting")
  livePost("revoked-before-body"); valid = false; tasks.removeAt(0).invoke(); valid = true
  check(live.snapshot()["stage"] == "received" && live.snapshot()["reason"] == "authority_unavailable")
  live.stopForUser()
  check(live.snapshot()["stage"] == null)
  result = "stored"
  data class BankCase(val source: String, val title: String, val message: String,
    val parser: String, val direction: String, val amount: Long)
  for ((source, title, message, parser, direction, amount) in listOf(
    BankCase("com.kakaobank.channel", "출금 7,000원", "입출금통장(1234) → 합성가게", "kakao-v1", "expense", 7000),
    BankCase("viva.republica.toss", "10,000원 입금", "합성상대 → 내 토스뱅크 통장", "toss-v1", "income", 10000)
  )) {
    check(live.start(bankSession(source)))
    val before = events.size
    for (other in NotificationSourceParser.bankPackages - source + "com.kakao.talk") {
      live.receive("other", other, null, false, wall, { error("inactive source queued") }) { error("inactive source read") }
    }
    live.receive("chosen", source, null, false, wall, { it() }) { title to message }
    val event = events.drop(before).single()
    check(event.sourceApp == source && event.parserVersion == parser &&
      event.direction == direction && event.amount == amount)
    check("paymentInstrument" !in event.wire()) { "Old pilot consent did not include payment instrument metadata" }
    check(!live.accepts(source, null))
    live.receive("after-complete", source, null, false, wall, { error("closed trial queued") }) { error("closed trial read") }
  }
  val toss = "viva.republica.toss"
  for ((title, body, outcome) in listOf(
    Triple("19,800원 결제", "KB국민체크|가상상점", null),
    Triple("19,800원 출금", "KB국민체크|가상상점", "pilot_format"),
    Triple("19,800원 출금", "내 토스뱅크 → 가상상점", "pilot_format"),
    Triple("19,800원 출금", "내 토스뱅크 통장 → 가상 결제", "pilot_format"),
    Triple("19,800원 출금", "가상상점", "pilot_format")
  )) {
    check(live.start(bankSession(toss)))
    val before = events.size
    live.receive("pilot-payment-scope", toss, null, false, wall, { it() }) { title to body }
    check(events.size == before && live.snapshot()["reason"] == outcome) {
      "New payment forms must not cause a send under the existing cash-only pilot"
    }
    live.stopForUser()
  }
  check(live.start(kbSession))
  val beforeDebit = events.size
  live.receive("old-kb-pilot-debit", "com.kbstar.kbbank", null, false, wall, { it() }) {
    "출금 19,800원" to "가상상점 체크카드출금 19,800원 잔액 90,000원"
  }
  check("paymentInstrument" !in events.drop(beforeDebit).single().wire()) {
    "The old pilot can still deliver the confirmed KB cash debit, without the new classification"
  }
  val alarms = mutableListOf<() -> Unit>()
  var timerStops = 0
  val timed = BackgroundNotificationEngine({now}, {wall}, transport, false, true,
    onStop = { timerStops++ },
    scheduleExpiry = { delay, callback -> check(delay == 600000L); alarms.add(callback); { Unit } })
  timed.connection(true); check(timed.start(kbSession)); now += 500000; timed.stop()
  check(timed.start(kbSession)); val stopsBefore = timerStops; now += 100000; alarms.first()()
  check(timerStops == stopsBefore)
  check(timed.snapshot()["running"] == true)
  now += 500000; alarms.last()()
  check(timerStops == stopsBefore + 1)
  check(timed.snapshot()["reason"] == "pilot_expired" && timed.snapshot()["running"] == false)
  var closes=0
  val noAck = object:BackgroundNotificationTransport by transport {
    override fun closePilot(session:BackgroundCaptureSession) { closes++; error("offline") }
  }
  val offline=BackgroundNotificationEngine({now},{wall},noAck,false,true)
  offline.connection(true); check(offline.start(kbSession)); offline.connection(false)
  check(closes==1 && runCatching { offline.stopForUser() }.isFailure)
  check(runCatching { offline.stopForUser() }.isFailure && closes==1)
  check(!offline.start(kbSession)); check(offline.snapshot()["reason"]=="pilot_close_unconfirmed")
  val shortSession = bankSession("com.kbstar.kbbank")
  val short = object:BackgroundNotificationTransport by transport {
    override fun begin(session:BackgroundCaptureSession,current:()->Boolean):Boolean {
      session.bindPilot(now,2100);return current()
    }
  }
  var completeClose:(()->Unit)?=null
  val bounded=BackgroundNotificationEngine({now},{wall},short,false,true,dispatchClose={completeClose=it})
  bounded.connection(true);check(bounded.start(shortSession));now+=2099
  verifyHook={now++}
  bounded.receive("short","com.kbstar.kbbank",null,false,wall,{it()}) { error("read after server deadline") }
  verifyHook=null
  check(bounded.snapshot()["reason"]=="pilot_closing");checkNotNull(completeClose)()
  check(bounded.snapshot()["reason"]=="pilot_expired")
  check(NotificationSourceParser.parse("viva.republica.toss", "출금 19,800원", body, wall) == null)
  check(NotificationSourceParser.parse("viva.republica.toss", "10,000원 입금", "가상상대 → 내 토스뱅크 통장", wall)?.parserVersion == "toss-v1")
  check(NotificationClock.transactionTime("11/04 10:00", wall) == null)
  check(NotificationClock.transactionTime("2026/02/30 10:00", wall) == null)
  check(NotificationClock.transactionTime("2030/11/04 10:00", wall) == null)
  check(NotificationClock.transactionTime("2026/11/04 10:00", wall)?.get("occurredAt") == "2026-11-04T01:00:00.000Z")
  println("Background capture: source/epoch/deadline/revocation/capacity/time checks passed")
}
