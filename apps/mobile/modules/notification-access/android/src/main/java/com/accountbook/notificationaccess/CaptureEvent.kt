package com.accountbook.notificationaccess

import java.util.UUID

/** 전체 계좌 단서/원문은 보내지 않는다. 결제수단은 고정한 분류값으로만 전달한다. */
data class CaptureEvent(val eventId: String, val sourceApp: String, val direction: String,
  val amount: Long, val counterpartyName: String?, val localTime: String, val receivedAt: Long,
  val accountSuffix: String? = null, val parserVersion:String="kb-v1",
  val arrival:Map<String,Any>?=null, val paymentInstrument: PaymentInstrument? = null) {
  fun wire(): Map<String, Any?> = mapOf("eventId" to eventId, "sourceApp" to sourceApp,
    "parserVersion" to parserVersion, "direction" to direction, "amount" to amount,
    "counterpartyName" to counterpartyName, "localTime" to localTime,
    "receivedAt" to receivedAt, "timeNeedsReview" to true, "accountSuffix" to accountSuffix) +
    (arrival?.let { mapOf("arrival" to it) } ?: emptyMap()) +
    (paymentInstrument?.let { mapOf("paymentInstrument" to it.wireValue) } ?: emptyMap())

  companion object {
    /** @param source 실제 OS 출처(합성을 은행으로 바꾸지 않음) @param preview 검증된 판독 결과 */
    fun from(source: String, preview: CashPreview,runId:String?=null,elapsedMs:Long=0) = CaptureEvent(UUID.randomUUID().toString(),
      source, preview.direction, preview.amount, preview.counterparty, preview.localTime, preview.receivedAt,
      preview.accountHint?.takeLastWhile { it.isDigit() }?.takeIf { it.length in 3..4 },preview.parserVersion,
      runId?.let{mapOf("runId" to it,"elapsedMs" to elapsedMs)},
      preview.paymentInstrument.takeIf { source == "com.kbstar.kbbank" || source == "viva.republica.toss" })
  }
}
