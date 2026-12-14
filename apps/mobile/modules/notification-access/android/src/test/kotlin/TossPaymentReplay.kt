package com.accountbook.notificationaccess

import java.io.File
import java.time.Instant
import java.util.UUID
import org.json.JSONObject

/** Synthetic strings go through the current Android parser and wire serializer on the host only. */
object TossPaymentReplay {
  @JvmStatic fun main(args: Array<String>) {
    require(args.size == 1)
    val toss = "viva.republica.toss"
    val kb = "com.kbstar.kbbank"
    val time = Instant.parse("2026-11-02T01:00:00Z").toEpochMilli()
    val runId = UUID.randomUUID().toString()
    val out = JSONObject()
    fun probe(id: String, app: String, title: String, body: String, delay: Long = 1_000L) {
      val decision = NotificationSourceParser.decide(app, title, body, time + delay)
      val row = when (decision) {
        CashDecision.Ignore -> JSONObject().put("decision", "ignore")
        CashDecision.ReviewFormat -> JSONObject().put("decision", "review_format")
        is CashDecision.Record -> {
          val event = CaptureEvent.from(app, decision.preview, runId, 10_000L + delay)
          JSONObject().put("decision", "record")
            .put("accountHint", decision.preview.accountHint ?: JSONObject.NULL)
            .put("payload", captureSyntheticPost(event))
        }
      }
      out.put(id, row)
      val payload = row.optJSONObject("payload")
      println("$id: ${row.getString("decision")}; merchant=${payload?.optString("counterpartyName")}; suffixSent=${payload?.has("accountSuffix") == true}")
    }
    probe("kbWithdrawal", kb, "출금 19,800원",
      "예*시님 11/02 10:00 000000-**-***321 한일마트 체크카드출금 19,800원 잔액 90,000원", 0L)
    probe("forwardedCard", toss, "19,800원 결제", "KB국민체크|한일마트")
    probe("forwardedCardSpaces", toss, "19,800원 결제", "KB국민체크 | 한일마트(일시불)")
    probe("forwardedCashTitle", toss, "19,800원 출금", "KB국민체크|한일마트")
    probe("directQuoted", toss, "19,800원 출금", "내 토스뱅크 → 한일마트")
    probe("directSupported", toss, "19,800원 출금", "내 토스뱅크 통장 → 한일마트")
    probe("unknownCard", toss, "19,800원 결제", "한일마트")
    probe("unknownCash", toss, "19,800원 출금", "한일마트")
    probe("directLate", toss, "19,800원 출금", "내 토스뱅크 통장 → 한일마트", 30_000L)
    val failures = mutableListOf<String>()
    for ((id, instrument) in listOf(
      "kbWithdrawal" to "kb-check-card",
      "forwardedCard" to "kb-check-card",
      "forwardedCardSpaces" to "kb-check-card",
      "forwardedCashTitle" to "kb-check-card",
      "directQuoted" to "toss-bank",
      "directSupported" to "toss-bank",
      "unknownCard" to "unknown",
      "unknownCash" to "unknown",
      "directLate" to "toss-bank"
    )) {
      val payload = out.getJSONObject(id).optJSONObject("payload")
      if (payload == null || payload.optString("counterpartyName") != "한일마트" ||
          payload.optString("paymentInstrument") != instrument ||
          payload.optString("type") != "expense" || payload.optLong("amountKrw") != 19_800L) {
        failures += "$id must serialize the merchant and the $instrument class separately"
      }
      if (id != "kbWithdrawal" && payload?.has("accountSuffix") == true)
        failures += "$id must not manufacture a Toss account suffix"
    }
    check(failures.isEmpty()) { failures.joinToString("\n") }
    File(args[0]).writeText(out.toString(), Charsets.UTF_8)
  }
}
