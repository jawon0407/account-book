package com.accountbook.notificationaccess

import java.util.UUID

/** 합성 알림의 개별 전달 계약. 실제 Android 권한/서버 저장을 증명하지 않는다. */
fun checkCaptureDelivery() {
  var now = 100L
  val engine = CaptureEngine("com.android.shell") { now }
  engine.foreground(true); engine.connection(true)
  fun start(): Int = engine.begin().also { check(engine.renew(it, engine.beginVerification(it))) }
  fun receive(key: String) = engine.receive(key, "com.android.shell", false, 1000L) {
    "출금 19,800원" to "가*나 10/29 15:53 123456-**-***789 가상상점\n체크카드출금 19,800 잔액230,121"
  }
  val first = start()
  receive("first"); receive("first"); receive("second")
  val events = engine.pendingEvents(first)
  check(events.size == 2 && events.map { it.eventId }.toSet().size == 2)
  events.forEach { check(UUID.fromString(it.eventId).version() == 4) }
  check(engine.pendingEvents(first) == events) // Reads do not regenerate IDs or drain.
  val wire = events.first().wire()
  check(wire.keys == setOf("eventId", "sourceApp", "parserVersion", "direction", "amount",
    "counterpartyName", "localTime", "receivedAt", "timeNeedsReview", "accountSuffix", "arrival"))
  check(wire["accountSuffix"] == "789")
  check(CaptureEvent.from("com.android.shell",CashPreview("expense",1,"합성","123456","","".length+1000L)).accountSuffix == null)
  check(wire["sourceApp"] == "com.android.shell" && wire["amount"] == 19800L)
  check(wire["counterpartyName"] == "가상상점" && wire["timeNeedsReview"] == true)
  check(!engine.acknowledge(first - 1, events.first().eventId))
  check(!engine.acknowledge(first, UUID.randomUUID().toString()))
  check(engine.acknowledge(first, events.first().eventId))
  check(!engine.acknowledge(first, events.first().eventId))
  receive("first") // Acknowledged source notification still cannot enqueue twice.
  check(engine.pendingEvents(first) == listOf(events.last()))
  engine.stop()
  check(engine.pendingEvents(first).isEmpty())
  val next = start(); receive("third")
  check(!engine.acknowledge(first, engine.pendingEvents(next).single().eventId))
  check(engine.pendingEvents(first).isEmpty() && engine.pendingEvents(next).size == 1)

  for (boundary in listOf("stop", "background", "disconnect", "expiry")) {
    val epoch = start(); receive("boundary-$boundary")
    when (boundary) {
      "stop" -> engine.stop()
      "background" -> engine.foreground(false)
      "disconnect" -> engine.connection(false)
      "expiry" -> now += 5000
    }
    check(engine.pendingEvents(epoch).isEmpty() && engine.snapshot().last == null)
    engine.foreground(true); engine.connection(true)
  }
  val capacity = start()
  repeat(32) { receive("capacity-$it") }
  check(engine.pendingEvents(capacity).size == 32)
  receive("capacity-32")
  check(!engine.snapshot().running && engine.pendingEvents(capacity).isEmpty())

  val bank = CaptureEngine("com.kbstar.kbbank") { 100L }
  bank.foreground(true); bank.connection(true)
  val bankEpoch = bank.begin(); check(bank.renew(bankEpoch, bank.beginVerification(bankEpoch)))
  bank.receive("bank", "com.kbstar.kbbank", false, 1000L) {
    "출금 19,800원" to "가*나 10/29 15:53 123456-**-***789 가상상점\n체크카드출금 19,800 잔액230,121"
  }
  check(bank.snapshot().parsed == 1 && bank.pendingEvents(bankEpoch).isEmpty())
  println("PASS: synthetic delivery identity, capacity, acknowledgement and stop boundaries")
}
