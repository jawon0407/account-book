package com.accountbook.notificationaccess

/** All identifiers and monetary values are invented; no inbox, device or network access. */
fun checkFinancialMessageFormats() {
  val shell = "com.android.shell"
  val receivedAt = 1785583200000L
  val nh = "NH농협"
  val mg = "MG새마을금고"
  val nhIncome = "농협 입금3,210원\n02/03 09:14 111-****-2222-33\n가상인 잔액28,765원"
  val nhFee = "농협02/04 05:23 111-****-2222-33\n자동출금710원(UMS수수료)\n잔액28,055원"
  val mgExpense = "[Web발신]\n<새마을금고>111122**3\n(주)가상상점 출금4,321\n잔액12,345원 02/05 16:45"
  val mgFee = "[Web발신]\n[새마을금고] 1111-2222-****-3\n입출금알림수수료 230원 출금\n111122**3 02/06 04:12\n잔액0원"
  val engine = CaptureEngine(shell) { 100L }
  engine.foreground(true); engine.connection(true)
  val epoch = engine.begin()
  check(engine.renew(epoch, engine.beginVerification(epoch)))
  fun deliver(key: String, title: String, body: String) {
    engine.receive(key, shell, false, receivedAt, receivedAt) { title to body }
  }
  for ((index, message) in listOf(nh to nhIncome, nh to nhFee, mg to mgExpense, mg to mgFee).withIndex()) {
    repeat(2) { deliver("os-$index", message.first, message.second) }
  }
  deliver("scheduled", "NH농협카드", "카드결제금액\n결제예정금액 안내\n결제계좌에 입금된 금액은 당일 출금되지 않을 수 있습니다.")
  deliver("cancelled", "KB국민카드", "[KB국민카드] 가상상점 이용건 전체취소(-4,321원)")
  val events = engine.pendingEvents(epoch)
  check(events.size == 4 && engine.snapshot().unrecognized == 0) { "Four distinct cash events expected; neither card notice warrants a review hint" }
  check(events.map { it.direction to it.amount } == listOf("income" to 3210L, "expense" to 710L, "expense" to 4321L, "expense" to 230L))
  check(events.map { it.counterpartyName } == listOf("가상인","UMS수수료","(주)가상상점","입출금알림수수료"))
  check(events.map { it.localTime } == listOf("02/03 09:14","02/04 05:23","02/05 16:45","02/06 04:12"))
  check(events.all { it.receivedAt == receivedAt && NotificationClock.transactionTime(it.localTime, it.receivedAt) == null &&
    it.sourceApp == shell && it.parserVersion == "financial-message-v1" && it.accountSuffix == null })
  check(events.map { it.eventId }.distinct().size == 4)
  deliver("separate-purchase", mg, mgExpense)
  check(engine.pendingEvents(epoch).size == 5) { "A distinct notification with identical text is not an OS redelivery" }
  fun decide(source: String, title: String, body: String) = NotificationSourceParser.decide(source, title, body, receivedAt)
  for (source in listOf("com.kakao.talk","com.google.android.apps.messaging","com.samsung.android.messaging","com.kbstar.kbbank"))
    check(decide(source, nh, nhIncome) == CashDecision.Ignore)
  check(decide(shell, "친구", nhIncome) == CashDecision.Ignore)
  check(decide(shell, nh, nhIncome.substringBefore(" 잔액")) == CashDecision.ReviewFormat)
  check(decide(shell, nh, "새 메시지가 있습니다") == CashDecision.Ignore)
  for (impossible in listOf("00/01 09:00", "02/30 08:30", "04/31 12:12", "12/00 18:30", "01/01 24:00", "12/31 23:60"))
    check(decide(shell, nh, nhIncome.replace("02/03 09:14", impossible)) == CashDecision.ReviewFormat)
  check(decide(shell, nh, nhIncome.replace("02/03 09:14","02/29 23:59")) is CashDecision.Record)
  check(decide(shell, nh, "농협 입금 예정 2,000원") == CashDecision.Ignore)
  check(decide(shell, mg, nhIncome) !is CashDecision.Record)
  for (bad in listOf(nhIncome.replace("3,210원", "32,10원"), nhIncome.replace("3,210원", "0원"),
    nhIncome.replace("****", "1234"), nhIncome.replace("가상인", "가상인 인증번호"),
    nhIncome.substringBefore(" 잔액"), nhIncome + "\n" + nhIncome))
    check(decide(shell, nh, bad) !is CashDecision.Record)
  check(decide(shell, mg, mgFee.replace("111122**3", "444455**6")) !is CashDecision.Record)
  check(decide(shell, mg, mgExpense.replace("(주)가상상점", "가상상점 출금100")) !is CashDecision.Record)
  check(decide(shell, nh, nhIncome.replace("가상인", "가상인 111-2222-3333")) !is CashDecision.Record)
  check(decide(shell, mg, mgExpense.replace("출금4,321", "출금예정4,321")) == CashDecision.Ignore)
  check(decide(shell, mg, mgExpense.replace("\n", "\r\n")) is CashDecision.Record)
  println("PASS: four NH/MG synthetic formats, replay, card exclusions and source isolation")
}
