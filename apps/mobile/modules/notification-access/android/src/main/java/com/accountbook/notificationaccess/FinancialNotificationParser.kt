package com.accountbook.notificationaccess

import java.text.Normalizer

/** 확인한 입출금 템플릿만 해석한다. 결제 승인/예정/일반 대화는 거래로 만들지 않는다. */
object FinancialNotificationParser {
  private const val MONEY = POSITIVE_KRW
  private val tossTitle = Regex("^($MONEY)원 (입금|출금|결제)$")
  private val tossIncoming = Regex("""^([^\r\n]{0,80}) → 내 토스뱅크(?: 통장)?$""")
  private val tossOutgoing = Regex("""^내 토스뱅크(?: 통장)? → ([^\r\n]{0,80})$""")
  private val tossPilotIncoming = Regex("""^([^\r\n]{0,80}) → 내 토스뱅크 통장$""")
  private val tossPilotOutgoing = Regex("""^내 토스뱅크 통장 → ([^\r\n]{0,80})$""")
  private val tossKbCard = Regex("""^KB국민체크[ \t]*[|｜][ \t]*([^\r\n]{1,80})$""")
  private val tossMerchant = Regex("""[\p{L}\p{N}()&·. \-]{1,80}""")
  private val installment = Regex("""[ \t]*\(일시불\)$""")
  private val cashVeto = Regex("인증번호|OTP|광고|승인|취소|예정|결제", RegexOption.IGNORE_CASE)
  private val tossVeto = Regex("인증번호|인증코드|일회용|OTP|광고|승인|취소|예정|예약|요청|실패|거절|혜택|쿠폰|대기", RegexOption.IGNORE_CASE)
  private val descriptiveText = Regex("결제|통장|처리|알려|자세히|확인|완료|카드")
  private val labelSeparators = Regex("""[^\p{L}\p{N}]""")
  private val sensitiveKoreanLabel = Regex("인증(?:번호|코드|숫자|키)|비밀번호|비밀코드|보안코드|일회용|승인(?:번호|코드)|카드(?:번호|핀)|계좌번호|거래번호|참조번호|핀번호")
  private val sensitiveCodeContext = Regex("""(?:인증|핀)\p{Nd}{3,}|\p{Nd}{3,}(?:인증|핀)""")
  private val sensitiveLatinLabel = Regex(
    """(?<![a-z])(?:p[^\p{L}\p{N}]*i[^\p{L}\p{N}]*n|o[^\p{L}\p{N}]*t[^\p{L}\p{N}]*p|cv[cv]|password|passcode)(?![a-z])""",
    RegexOption.IGNORE_CASE
  )
  private val additionalPasswordLabel = Regex(
    """(?<![a-z])pass[^\p{L}\p{N}]++(?:word|code)(?![a-z])""",
    RegexOption.IGNORE_CASE
  )
  private val codeSpaces = Regex("""[\p{Zs}\t]""")
  private val standaloneCode = Regex("""\p{Nd}{4,8}""")

  fun parse(title: String, body: String, receivedAt: Long): CashPreview? {
    CashNotificationParser.parse(title, body, receivedAt)?.let { return it }
    if (receivedAt <= 0 || title.length > 100 || body.length > 2048) return null
    if (cashVeto.containsMatchIn(title) || cashVeto.containsMatchIn(body)) return null
    val kakao=Regex("^(입금|출금) ($MONEY)원$").matchEntire(title)
    if (kakao != null) {
      val income=kakao.groupValues[1]=="입금"
      val row=Regex(if(income) "^([^\\r\\n]{0,80}) → 입출금통장\\(([0-9]{4})\\)$" else "^입출금통장\\(([0-9]{4})\\) → ([^\\r\\n]{0,80})$").matchEntire(body) ?: return null
      val party=CashNotificationParser.safeParty(row.groupValues[if(income)1 else 2].trim())
      return CashPreview(if(income)"income" else "expense",amount(kakao.groupValues[2])?:return null,party,row.groupValues[if(income)2 else 1],"",receivedAt,"kakao-v1")
    }
    parseToss(title, body, receivedAt, allowPaymentDetails = false)?.let { return it }
    // 문자/카카오톡의 임의 문장을 은행으로 추측하지 않는다. 명시적인 금융 발신 제목과 완전한 구조가 필요하다.
    if(title !in setOf("[KB국민은행]","[카카오뱅크]","[토스뱅크]"))return null
    val message=Regex("^(입금|출금) ($MONEY)원\\n계좌 끝자리 ([0-9]{3,4})\\n상대 ([^\\r\\n]{1,80})$").matchEntire(body)?:return null
    val party=message.groupValues[4].trim()
    if(party.isEmpty()||party.any{it.isISOControl()})return null
    return CashPreview(if(message.groupValues[1]=="입금")"income" else "expense",amount(message.groupValues[2])?:return null,party,message.groupValues[3],"",receivedAt,"financial-message-v1")
  }

  /** Only the verified Toss app can emit forwarded payments or a payment requiring review. */
  internal fun parseToss(title: String, body: String, receivedAt: Long, allowPaymentDetails: Boolean): CashPreview? {
    val veto = if (allowPaymentDetails) tossVeto else cashVeto
    if (receivedAt <= 0 || title.length > 100 || body.length > 2048 ||
        veto.containsMatchIn(title) || veto.containsMatchIn(body) || hasSensitivePaymentLabel(body)) return null
    val head = tossTitle.matchEntire(title) ?: return null
    val amount = amount(head.groupValues[1]) ?: return null
    val operation = head.groupValues[2]
    fun result(party: String?, instrument: PaymentInstrument): CashPreview =
      CashPreview(if (operation == "입금") "income" else "expense", amount, party, "", "", receivedAt,
        "toss-v1", instrument.takeIf { allowPaymentDetails })
    if (operation != "결제") {
      val direct = when {
        operation == "입금" -> if (allowPaymentDetails) tossIncoming else tossPilotIncoming
        else -> if (allowPaymentDetails) tossOutgoing else tossPilotOutgoing
      }
      direct.matchEntire(body)?.let {
        val label = it.groupValues[1].trim()
        if (isStandaloneCode(label)) return null
        return result(CashNotificationParser.safeParty(label), PaymentInstrument.TOSS_BANK)
      }
    }
    if (!allowPaymentDetails || operation == "입금") return null
    val forwarded = tossKbCard.matchEntire(body)?.groupValues?.get(1)
    val label = if (forwarded == null) body else installment.replace(forwarded, "").trim()
    if (!tossMerchant.matches(label) || isStandaloneCode(label) ||
        (forwarded == null && descriptiveText.containsMatchIn(label))) return null
    val party = CashNotificationParser.safeParty(label.trim()) ?: return null
    return result(party, if (forwarded != null) PaymentInstrument.KB_CHECK_CARD else PaymentInstrument.UNKNOWN)
  }

  /** Normalize only for exclusion: never admit or rewrite a merchant based on these derived strings. */
  internal fun hasSensitivePaymentLabel(body: String, includeAdditionalPasswordLabels: Boolean = false): Boolean {
    val normalized = Normalizer.normalize(body, Normalizer.Form.NFKC)
    val compact = labelSeparators.replace(normalized, "")
    return (includeAdditionalPasswordLabels &&
      ("비번" in compact || additionalPasswordLabel.containsMatchIn(normalized))) ||
      sensitiveKoreanLabel.containsMatchIn(compact) || sensitiveCodeContext.containsMatchIn(compact) ||
      sensitiveLatinLabel.containsMatchIn(normalized)
  }

  private fun isStandaloneCode(label: String): Boolean =
    standaloneCode.matches(codeSpaces.replace(label, ""))

  private fun amount(value:String):Long?=value.replace(",","").toLongOrNull()?.takeIf{it in 1..999999999999L}
}
