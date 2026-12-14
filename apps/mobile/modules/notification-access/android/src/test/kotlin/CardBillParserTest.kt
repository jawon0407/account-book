package com.accountbook.notificationaccess

fun checkCardBills() {
  checkBillCalendar()
  val time = java.util.GregorianCalendar(java.util.TimeZone.getTimeZone("UTC")).apply {
    clear(); set(2026, 11, 30, 10, 0)
  }.timeInMillis
  val body = "[NH농협카드] 01월 12일 결제예정금액 안내\n■ 결제금액 : 24,000원 (포인트 600)\n■ 기준일 : 12월 15일\n※ 매출취소 시 결제계좌에서 당일 출금되지 않을 수 있습니다."
  fun parse(value: String, zone: String = "Asia/Seoul") = CardBillParser.parse("NH농협카드", value, time, zone)
  val expected = BillNotice("NH농협카드", "2027-01-12", 24000)
  check(parse(body) == expected && parse("카드결제금액\n24,000원\n$body") == expected)
  check(parse(body.replace("01월 12일","02월 13일"))?.dueDate == "2027-02-13") // D+45
  for (invalid in listOf("02월 14일", "02월 30일", "2026년 01월 12일"))
    check(parse(body.replace("01월 12일", invalid)) == null)
  for (invalid in listOf("0원", "23,00원", "9999999999999999999999원", "24000원 결제금액: 700원"))
    check(parse(body.replace("24,000원", invalid)) == null)
  check(parse("카드결제금액\n700원\n$body") == null && parse(body, "Missing/Zone") == null)
  check(parse(body.substringBefore("■ 기준일")) == null && parse("$body\n승인") == null)
  check(parse(body.replace("01월 12일", "12월 29일")) == null)
  check(parse(body.replace("01월 12일", "2028년 02월 29일"))?.dueDate == "2028-02-29")
  val locale = java.util.Locale.getDefault()
  try {
    java.util.Locale.setDefault(java.util.Locale.forLanguageTag("th-TH"))
    check(parse(body) == expected) { "billing years must not depend on the UI locale" }
  } finally { java.util.Locale.setDefault(locale) }
  check(parse("$body\n※ 이번 청구는 취소되었습니다.") == null)
  check(parse("$body\n※ 고객센터 0000-0000") == expected)
  val bills = mutableListOf<BillNotice>()
  var failWrite = false
  var rejectFirstJob = false
  val reservations = mutableSetOf<String>()
  var zone: String? = null
  val target = object : SyntheticBillTarget {
    override fun enabledZone(userId: String, deviceId: String, collector: Int, consent: Int) = zone
    override fun accept(userId: String, deviceId: String, collector: Int, consent: Int, eventKey: String, bill: BillNotice) {
      if (failWrite) throw java.io.IOException("synthetic local scheduling failure")
      bills.add(bill)
      reserveStoredBill { if (rejectFirstJob) false else { reservations.add(eventKey); true } }
    }
    override fun repair(userId:String,deviceId:String,collector:Int,consent:Int,eventKey:String) { reservations.add(eventKey) }
  }
  var authorized = true
  val transport = object : BackgroundNotificationTransport {
    override fun verify(session: BackgroundCaptureSession, current: () -> Boolean) = authorized && current()
    override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
      check(event.amount == 3210L && event.direction == "income")
      return "stored"
    }
    override fun cancel() {}
  }
  val engine = BackgroundNotificationEngine({ 1L }, { time }, transport, true, billTarget = target)
  engine.connection(true)
  check(engine.start(BackgroundCaptureSession.create("https://localhost:3000", "A".repeat(43),
    "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", 1, 2, "https://localhost:3000")))
  var reads = 0
  fun post(key: String, source: String = "com.android.shell", tag: String = "account-book-test-bill") {
    engine.receive(key, source, tag, false, time, {it()}) { reads++; "NH농협카드" to body }
  }
  post("off"); check(bills.isEmpty())
  zone = "Asia/Seoul"
  post("other", "com.kakao.talk"); post("tag", tag="other"); check(reads == 1)
  post("on"); post("on"); check(bills == listOf(expected))
  reservations.clear();post("on")
  check(reservations.size==1 && reads==2 && bills.size==1) { "Repair a known receipt without reading the message or inserting another bill" }
  failWrite = true; post("retryable")
  engine.receive("cash", "com.android.shell","account-book-test-cash",false,time,{it()}) {
    "NH농협" to "농협 입금3,210원\n02/03 09:14 111-****-2222-33\n가상인 잔액28,765원"
  }
  check(engine.snapshot()["running"]==true && engine.snapshot()["stored"]==1) { "A reminder failure stopped legitimate cash capture" }
  failWrite = false; post("retryable"); post("retryable")
  check(bills == listOf(expected,expected)) { "An OS redelivery must retry the rejected reminder only, then deduplicate it" }
  reservations.clear(); rejectFirstJob=true
  post("first-job-refused")
  check(reservations.isEmpty() && bills.size==3)
  rejectFirstJob=false
  post("first-job-refused"); post("first-job-refused")
  check(reads==5 && bills.size==3 && reservations.size==1) { "After durable storage only the job may be retried, not the body" }
  check(runCatching { reserveStoredBill { throw IllegalStateException("scheduler unavailable") } }.exceptionOrNull() is BillReservationPending)
  var clears=0
  for(throws in listOf(false,true)) {
    check(runCatching { maintainBillScope({clears++}) {
      reserveStoredBill { if(throws) error("job unavailable") else false }
    } }.exceptionOrNull() is BillReservationPending)
  }
  check(clears==0)
  check(runCatching {maintainBillScope({clears++}) {error("vault write failed")}}.isFailure && clears==1)
  authorized = false; post("revoked"); check(reads == 5 && bills.size == 3)
  check(engine.snapshot()["stored"] == 0 && engine.snapshot()["unrecognized"] == 0)
  println("PASS: scheduled bills are private, opt-in, source-bound and never cash events")
}
