package com.accountbook.notificationaccess

/** Product KB pilot engine in a JVM. Only the OS input/clock and transport are simulated. */
object KbDisplayAcceptance {
  private const val source = "com.kbstar.kbbank"
  private const val header = "모*씨님 11/20 12:10 000000-**-***321"
  private const val received = 1795144200000L
  private enum class Route { RECORD, RECORD_MISSING_PARTY, REVIEW_NO_POST, IGNORE }
  private data class Sample(val id: String, val title: String, val body: String, val want: Route,
    val direction: String? = null, val amount: Long? = null, val party: String? = null, val hasHeader: Boolean = false)

  // Expectations reflect which fields the fixture author showed, not parser output.
  private fun samples(): List<Sample> = buildList {
    var n = 0
    for (income in listOf(true, false)) for (balance in listOf(false, true))
      for (method in listOf(false, true)) for (showParty in listOf(false, true)) {
        val suffix = (++n).toString().padStart(2, '0')
        val title = if (income) "입금 6,700원" else "출금 4,900원"
        val name = if (income) "모의 송금인" else "모의상점"
        val operation = if (income) "전자금융입금 6,700원" else "오픈뱅킹출금 4,900원"
        val rest = (if (method) "\n$operation" else "") + (if (balance) "\n잔액 91,000원" else "")
        val base = Sample("K$suffix", title, header + (if (showParty) " $name" else "") + rest,
          if (showParty) Route.RECORD else Route.RECORD_MISSING_PARTY,
          if (income) "income" else "expense", if (income) 6700L else 4900L, name.takeIf { showParty }, true)
        add(base)
        // With no name there is no field to move: don't count an identical layout twice.
        if (showParty) add(base.copy(id = "L$suffix", body = "$header\n$name$rest"))
      }
    add(Sample("C01", "출금 4,900원", "모의상점 오픈뱅킹출금 4,900원", Route.RECORD, "expense", 4900, "모의상점"))
    add(Sample("C02", "출금 4,900원", "모의상점 간편정산출금 4,900원 잔액 91,000원",
      Route.RECORD_MISSING_PARTY, "expense", 4900))
    add(Sample("C03", "출금 4,900원", "모의상점 오픈뱅킹 오픈뱅킹출금 4,900원 잔액 91,000원",
      Route.RECORD, "expense", 4900, "모의상점 오픈뱅킹"))
    add(Sample("X01", "출금 4,900원", "오픈뱅킹출금 9,900원 잔액 91,000원", Route.REVIEW_NO_POST))
    add(Sample("X02", "입금 6,700원", "오픈뱅킹출금 6,700원 잔액 91,000원", Route.REVIEW_NO_POST))
    add(Sample("X03", "출금 4,900원", "출금 4,900원\n출금 4,900원", Route.REVIEW_NO_POST))
    add(Sample("X04", "KB스타뱅킹", "전자금융입금 완료\n잔액 91,000원", Route.REVIEW_NO_POST))
    add(Sample("X05", "KB스타뱅킹", "계좌 거래 완료\n거래금액 6,700원\n잔액 91,000원", Route.REVIEW_NO_POST))
    add(Sample("X06", "KB스타뱅킹", "잔액 91,000원", Route.IGNORE))
    add(Sample("X07", "카드 승인", "모의상점 4,900원 일시불", Route.IGNORE))
    add(Sample("X08", "카드 승인 취소", "취소 4,900원", Route.IGNORE))
    add(Sample("X09", "결제예정금액 안내", "내일 출금 예정 4,900원", Route.IGNORE))
    add(Sample("X10", "KB스타뱅킹", "인증번호 안내", Route.IGNORE))
  }

  private fun run(s: Sample): Boolean {
    val events = mutableListOf<CaptureEvent>()
    val sink = object : BackgroundNotificationTransport {
      override fun verify(session: BackgroundCaptureSession, current: () -> Boolean) = current()
      override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
        check(current()); events.add(event); return "stored" // receipt stub, not a ledger
      }
      override fun cancel() {}
    }
    val engine = BackgroundNotificationEngine({ 100L }, { received }, sink, syntheticOnly = false, liveEnabled = true)
    val origin = "https://localhost:3000"
    val session = BackgroundCaptureSession.create(origin, "A".repeat(43), "123e4567-e89b-42d3-a456-426614174001",
      "123e4567-e89b-42d3-a456-426614174002", 1, 2, origin, source)
    engine.connection(true)
    check(engine.start(session))
    var reads = 0
    engine.receive(s.id, source, null, false, received, { it() }) { reads++; s.title to s.body }
    val state = engine.snapshot()
    val event = events.singleOrNull()
    val got = when {
      event != null && state["stage"] == "stored" && state["reason"] == "pilot_complete" ->
        if (event.counterpartyName == null) Route.RECORD_MISSING_PARTY else Route.RECORD
      events.isEmpty() && state["stage"] == "format_rejected" && state["reason"] == "pilot_format" -> Route.REVIEW_NO_POST
      events.isEmpty() && state["stage"] == "examined" && state["running"] == true -> Route.IGNORE
      else -> null
    }
    val valid = reads == 1 && got == s.want && event?.amount == s.amount &&
      event?.direction == s.direction && event?.counterpartyName == s.party &&
      (event == null || (event.sourceApp == source && event.accountSuffix == (if (s.hasHeader) "321" else null) &&
        event.localTime == (if (s.hasHeader) "11/20 12:10" else "")))
    println("${s.id} ${if (valid) "PASS" else "FAIL"} expected=${s.want} actual=$got send=${events.size} " +
      "direction=${event?.direction} amount=${event?.amount} party=${if (event?.counterpartyName == null) "absent" else if (event.counterpartyName == s.party) "match" else "wrong"}")
    return valid
  }

  @JvmStatic fun main(args: Array<String>) {
    val cases = samples()
    check(cases.map { it.id }.distinct().size == cases.size && cases.count { it.id.startsWith("K") } == 16)
    val failed = cases.filterNot(::run)
    println("KB display acceptance: ${cases.size - failed.size}/${cases.size}; failures=${failed.joinToString { it.id }}")
    check(failed.isEmpty()) { "KB display acceptance did not pass" }
  }
}
