package com.accountbook.notificationaccess

/** The reserved G7 test must never be interpreted as a normal notification. */
internal object SyntheticQwenEvidence {
  const val TAG = "account-book-test-qwen-ledger"
  const val ORIGIN = "https://localhost:3419"
}

/** Only completed, labelled account transfers. Unknown fields or conflicting roles fail closed. */
internal object BankPushEvidence {
  private val line = Regex("""([가-힣]{2,10}): ([^\p{Cc}\p{Cf}]{1,80})""")
  private val won = Regex("${POSITIVE_KRW}원")
  private val party = Regex("""[가-힣]{2,30}""")
  private val excluded = Regex("광고|인증|일회용|승인|취소|예정|요청|예약|실패|거절|보류|수수료")
  private val roles = mapOf("처리상태" to "status", "거래구분" to "direction", "입출금구분" to "direction",
    "거래금액" to "amount", "처리금액" to "amount", "거래상대" to "party", "거래처" to "party",
    "잔액" to "balance", "수수료" to "fee")
  private val relevant = setOf("direction", "amount", "party")

  internal class Input(private val quotes: Map<String, String>, private val version: String) {
    val prompt = "Copy these transaction lines exactly, one per line. Do not add anything else.\n\n" +
      quotes.values.joinToString("\n")

    fun verified(reply: String?, receivedAt: Long): CashPreview? {
      if (reply.isNullOrBlank() || reply.length >= 2048) return null
      val answers = mutableMapOf<String, String>()
      for (raw in reply.trim(' ', '\t', '\r', '\n').split("\n")) {
        val text = raw.trimEnd(' ', '\t', '\r')
        val role = roles[text.substringBefore(": ")] ?: return null
        if (role !in relevant || !line.matches(text) || answers.put(role, text) != null) return null
      }
      // Compare entire original lines, not just values or interchangeable labels.
      val direction = quotes.getValue("direction")
      val amount = quotes.getValue("amount")
      if (answers["direction"] != direction || answers["amount"] != amount) return null
      val verifiedParty = quotes["party"]?.takeIf { it == answers["party"] }?.substringAfter(": ")
      return CashPreview(if (direction.substringAfter(": ") == "입금") "income" else "expense",
        amount.substringAfter(": ").dropLast(1).replace(",", "").toLong(), verifiedParty,
        null, "", receivedAt, version)
    }
  }

  fun prepare(source: String, title: String, body: String, reserved: Boolean): Input? {
    if (body.length > 512) return null
    if (reserved) {
      if (source != "com.android.shell" || title != "합성 정산 확인") return null
    } else if (title !in setOf("계좌 거래 완료", "입출금 알림", "거래 완료")) return null
    // Never guess the underlying bank of a relayed payment from generic Toss wording.
    val version = when (source) {
      "com.android.shell" -> "financial-message-v1"
      "com.kbstar.kbbank" -> "kb-v1"
      "com.kakaobank.channel" -> "kakao-v1"
      else -> return null
    }
    val fields = linkedMapOf<String, String>()
    for (raw in body.split(Regex("\\r?\\n"))) {
      val (key, value) = line.matchEntire(raw)?.destructured ?: return null
      val role = roles[key] ?: return null
      if (reserved && key in setOf("입출금구분", "처리금액", "거래처")) return null
      if (fields.put(role, raw) != null) return null
      val valid = when (role) {
        "status" -> value == "완료"
        "direction" -> value == "입금" || value == "출금"
        "amount" -> won.matches(value)
        "party" -> party.matches(value) && !excluded.containsMatchIn(value) &&
          CashNotificationParser.safeParty(value) != null &&
          (source != "com.android.shell" || value.startsWith("모의") && value.length > 2)
        "balance", "fee" -> value == "0원" || won.matches(value)
        else -> false
      }
      if (!valid) return null
    }
    if (!fields.keys.containsAll(listOf("status", "direction", "amount"))) return null
    return Input(fields.filterKeys { it in relevant }, version)
  }
}
