package com.accountbook.notificationaccess

sealed class CashDecision {
  data class Record(val preview: CashPreview) : CashDecision()
  object ReviewFormat : CashDecision()
  object Ignore : CashDecision()
}

/** OS 출처와 판독 프로필을 결속한다. 한 은행의 문구를 다른 은행으로 추측하지 않는다. */
object NotificationSourceParser {
  val bankPackages = setOf("com.kbstar.kbbank", "com.kakaobank.channel", "viva.republica.toss")
  private val bankCashTitle = Regex("""(?:입금|출금) [0-9][0-9,]{0,15}원""")
  private val tossCashTitle = Regex("""[0-9][0-9,]{0,15}원 (?:입금|출금)""")
  private val tossReviewTitle = Regex("""[0-9][0-9,]{0,15}원 (?:입금|출금|결제)""")
  private val nonCash = Regex("인증번호|인증코드|일회용|OTP|광고|승인|취소|예정|요청", RegexOption.IGNORE_CASE)

  /** 형식 확인 건수는 거래가 아니다. 승인·일반 알림·식별할 수 없는 발신 앱은 제외한다. */
  fun decide(source: String, title: String, body: String, receivedAt: Long,
    syntheticLayoutTag: String? = null, allowPaymentDetails: Boolean = true): CashDecision {
    if (source !in bankPackages && source != "com.android.shell") return CashDecision.Ignore
    // Select only a parser, never a sender. The listener supplies the OS tag in synthetic builds only.
    val kb = source == "com.kbstar.kbbank" || (source == "com.android.shell" && syntheticLayoutTag in kbFixtureTags)
    if (receivedAt <= 0 || title.length > 100 || body.length > 2048 ||
        ((title.isBlank() || body.isBlank()) && !kb))
      return CashDecision.Ignore
    if (nonCash.containsMatchIn(title) || nonCash.containsMatchIn(body)) return CashDecision.Ignore
    if (kb) {
      CashNotificationParser.movement(title, body, receivedAt)?.let {
        return CashDecision.Record(it.withPaymentScope(allowPaymentDetails))
      }
      return if (bankCashTitle.matches(title) || CashNotificationParser.isIncompleteCompletion(title, body))
        CashDecision.ReviewFormat else CashDecision.Ignore
    }
    if (source == "com.android.shell")
      FinancialMessageParser.decide(title, body, receivedAt)?.let { return it }
    parse(source, title, body, receivedAt, allowPaymentDetails)?.let { return CashDecision.Record(it) }
    val needsReview = when (source) {
      "viva.republica.toss" -> (if (allowPaymentDetails) tossReviewTitle else tossCashTitle).matches(title)
      "com.android.shell" -> bankCashTitle.matches(title) || tossCashTitle.matches(title)
      else -> bankCashTitle.matches(title)
    }
    return if (needsReview) CashDecision.ReviewFormat else CashDecision.Ignore
  }

  private val kbFixtureTags = setOf("L02", "L04", "L06", "L10", "L12", "L14", "C01")
    .map { "account-book-test-kb-layout-$it" }.toSet()

  fun parse(source: String, title: String, body: String, receivedAt: Long,
    allowPaymentDetails: Boolean = true): CashPreview? {
    val result = when (source) {
      "com.kbstar.kbbank" -> CashNotificationParser.movement(title, body, receivedAt)
      "viva.republica.toss" -> FinancialNotificationParser.parseToss(title, body, receivedAt, allowPaymentDetails)
      "com.android.shell", "com.kakaobank.channel" ->
        FinancialNotificationParser.parse(title, body, receivedAt)
      else -> null
    } ?: return null
    val expected = when (source) {
      "com.kbstar.kbbank" -> "kb-v1"
      "com.kakaobank.channel" -> "kakao-v1"
      "viva.republica.toss" -> "toss-v1"
      "com.android.shell" -> result.parserVersion
      else -> return null
    }
    return result.takeIf { it.parserVersion == expected }?.withPaymentScope(allowPaymentDetails)
  }

  private fun CashPreview.withPaymentScope(allowPaymentDetails: Boolean): CashPreview =
    if (allowPaymentDetails || paymentInstrument == null) this else copy(paymentInstrument = null)
}
