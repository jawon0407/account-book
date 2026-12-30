package com.accountbook.notificationaccess

internal const val POSITIVE_KRW = "(?:[1-9][0-9]{0,11}|[1-9][0-9]{0,2}(?:,[0-9]{3}){1,3})"

enum class PaymentInstrument(val wireValue: String) {
  KB_CHECK_CARD("kb-check-card"),
  TOSS_BANK("toss-bank"),
  UNKNOWN("unknown")
}

/** 연도/시간대가 없는 은행 시각은 UTC로 추정하지 않는다. 원문은 결과에 넣지 않는다. */
data class CashPreview(val direction: String, val amount: Long, val counterparty: String?,
  val accountHint: String?, val localTime: String, val receivedAt: Long, val parserVersion:String="kb-v1",
  val paymentInstrument: PaymentInstrument? = null) {
  fun wire(): Map<String, Any?> = mapOf("direction" to direction, "amount" to amount,
    "counterparty" to counterparty, "accountHint" to accountHint, "localTime" to localTime,
    "receivedAt" to receivedAt, "timeNeedsReview" to true)
}

/** 실제 KB 출처에서 거래 사실을 먼저 확인하고, 아는 형식에서만 선택 정보를 보완한다. */
object CashNotificationParser {
  private const val MONEY = POSITIVE_KRW
  private val titlePattern = Regex("^(입금|출금) ($MONEY)원$")
  private const val METHOD = """(?:타행(?:이체|환)?|이체|체크카드|오픈뱅킹|전자금융|자동|모바일)"""
  private val forward = Regex("""$METHOD?(입금|출금)\s*[:：]?\s*($MONEY)\s*원(?:\s*완료)?""")
  private val reverse = Regex("""($MONEY)\s*원\s*(입금|출금)""")
  private val completedReverse = Regex("""(?:^|[\s:：])($MONEY)\s*원(?:이|을)?\s*(입금|출금)(?:되었습니다|됐습니다|되었어요|됐어요|완료)(?=[.!\s]|$)""")
  // Generic KB headings do not attest a payment; only admit a separate positive body fact.
  private val bankHeading = Regex("""(?:\[?(?:KB스타뱅킹|KB국민은행)\]?\s*)?(?:(?:계좌\s*)?(?:거래|입출금|입금|출금)?\s*(?:알림|통지|안내))?""")
  private val notPosted = Regex("""인증|일회용|OTP|광고|승인|취소|예정|예약|요청|실패|거절|거부|미처리|부족|보류|대기|미\s*(?:입금|출금)|(?:되지|하지)\s*(?:않|못)|아닙니다|불가|가능|한도|예상|예시|혜택|포인트|숨겨|숨김|해\s*주세요|바랍니다|완료\s*시(?:\s|$)|(?:입금|출금)\s*(?:전(?:\s|$)|하면|하려면)""", RegexOption.IGNORE_CASE)
  private val balance = Regex("""잔액\s*[:：]?\s*[0-9][0-9,]*\s*원?""")
  private val availableBalance = Regex("""(?m)(?<!\S)출금가능(잔액[ \t]*[:：]?[ \t]*(?:0|$MONEY)[ \t]*원?)[ \t]*(?=\r?$)""")
  private val directionCompleted = Regex("""$METHOD?(?:입금|출금)[ \t]*완료""")
  private val accountCompleted = Regex("""계좌[ \t]*거래[ \t]*완료""")
  private val labeledAmount = Regex("""거래[ \t]*금액[ \t]*[:：]?[ \t]*$MONEY[ \t]*원""")
  private val directionWord = Regex("입금|출금")
  private val numericToken = Regex(MONEY)
  private val afterDirection = Regex("""(입금|출금)(?:\s*금액)?\s*[:：]?\s*([+-]?[0-9][0-9.,]*)""")
  private val krwSuffix = Regex("""^[ \t]*(?:원(?![ \t]*(?:인|일)[ \t]*경우)|잔액|[\r\n]|$)""")
  private val wonAmount = Regex("""(?<![0-9.,])([+-]?[0-9][0-9.,]*)\s*원""")
  private const val CLOCK = """(?:[0-9]{4}/)?[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}"""
  private val timeToken = Regex("""(?<![0-9/])$CLOCK(?![0-9])""")
  private val labeledTime = Regex("""(?m)^거래\s*(?:일시|시각|시간)[ \t]*[:：]?[ \t]*($CLOCK)(?=\s|$)""")
  private val ownHint = Regex("""(?m)^(?:[^\s]{1,20}님\s+)?(?:내\s*계좌\s*[:：]?\s*|(?:[0-9]{4}/)?[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}\s+)([0-9*]{2,8}-[0-9*]{2,8}-[0-9*]{2,8})(?=\s|$)""")
  // Long identifiers may use Unicode digits or localized phone/account separators.
  private val privateNumber = Regex("""\p{Nd}[\p{Nd}\p{Zs}\p{Pd}*().·．]{5,}\p{Nd}""")
  private val memberHeader = Regex("""^[^\s]{1,20}님[ \t]""")
  // Match the whole layout: an optional balance cannot turn another line into a name.
  private const val NAME = """[\p{L}0-9()&· -]{1,80}?"""
  private val bareMethod = Regex(METHOD)
  private const val DETAIL_AMOUNT = """[ \t]+$MONEY[ \t]*원?"""
  private const val METHOD_AMOUNT = """$METHOD(?:입금|출금)$DETAIL_AMOUNT"""
  private const val BALANCE_ROW = """잔액[ \t]*(?:0|$MONEY)[ \t]*원?"""
  private val partyMethodRow = Regex("""($NAME)\s+$METHOD_AMOUNT\s+$BALANCE_ROW""")
  private val compactPartyRow = Regex("""($NAME)[ \t]+$METHOD_AMOUNT""")
  private val debitMethodRow = Regex("""(?:$NAME[ \t]+)?${METHOD}출금[ \t]+($MONEY)[ \t]*원?""")
  private val checkCardDebit = Regex("""(?<!\S)체크카드출금[ \t]+($MONEY)[ \t]*원?(?![\d.,])(?=\s|$)""")
  private val memberPartyRows = Regex("""($NAME)(?:\r?\n$METHOD_AMOUNT)?(?:\r?\n$BALANCE_ROW)?""")
  // Metadata only: do not add 자동이체 to the methods that can prove a movement.
  private val memberAutomaticDebitRows = Regex("""($NAME)\r?\n자동이체출금$DETAIL_AMOUNT(?:\r?\n$BALANCE_ROW)?""")
  private val missingAutomaticDebitParty = setOf("자동이체", "상대미표시", "미표시", "미상", "없음", "미지정")
  private val nonName = Regex("""계좌|끝자리|거래(?:금액|시각|시간|일시|내역)|(?:^| )(?:적요|메모|수수료|잔액|안내|알림)(?: |$)|(?:하세요|습니다|입니다|이에요|예요)$""")
  private val ownerLabel = Regex("""(?<![\p{L}\p{N}])예금주(?:명|정보)?(?:은|는|이|가)?(?![\p{L}\p{N}])""")
  private val emailLike = Regex("""\S+[@＠]\S+""")

  /** Only the verified KB app may use a monetary fact without the legacy metadata layout. */
  fun movement(title: String, rawBody: String, receivedAt: Long): CashPreview? {
    if (receivedAt <= 0 || title.length > 100 || rawBody.length > 2048) return null
    // Only a complete numeric balance field is metadata. Other uses of 가능 still veto a movement.
    val available = availableBalance.findAll(rawBody).singleOrNull()
    val body = available?.let { rawBody.replaceRange(it.range, it.groupValues[1]) } ?: rawBody
    if (notPosted.containsMatchIn(title) || notPosted.containsMatchIn(body)) return null
    val heading = title.trim()
    val fact = forward.matchEntire(heading)?.let { it.groupValues[1] to it.groupValues[2] }
      ?: reverse.matchEntire(heading)?.let { it.groupValues[2] to it.groupValues[1] }
      ?: completedReverse.matchEntire(heading.removeSuffix("."))?.let { it.groupValues[2] to it.groupValues[1] }
      ?: if (bankHeading.matches(heading)) bodyFact(rawBody, available)?.takeIf { (dir, _) ->
        directionWord.findAll(heading.replace("입출금", "")).all { it.value == dir }
      } else null
    val (direction, token) = fact ?: return null
    if (!numericToken.matches(token) || (available != null && direction != "출금")) return null
    val amount = token.replace(",", "").toLong()
    // A balance is not a second movement. Conflicting or multiple movement claims are not one entry.
    val details = balance.replace(body, " ").replace("입출금통장", "").replace("입출금계좌", "")
    if (afterDirection.findAll(body).any { !krwSuffix.containsMatchIn(body.substring(it.range.last + 1)) }) return null
    val directions = directionWord.findAll(details).map { it.value }.toList()
    if (directions.size > 1 || directions.any { it != direction }) return null
    for (pattern in listOf(afterDirection, wonAmount)) {
      val amounts = pattern.findAll(details).map { it.groupValues.last() }.toList()
      if (amounts.size > 1 || amounts.any { !numericToken.matches(it) || it.replace(",", "").toLong() != amount }) return null
    }
    parse(heading, body, receivedAt)?.let { return it }
    val match = ownHint.findAll(body).singleOrNull()
    val hint = match?.groupValues?.get(1)?.takeIf { '*' in it && it.any(Char::isDigit) }
    val memberDetails = match?.takeIf { it.range.first == 0 && hint != null && memberHeader.containsMatchIn(it.value) }
      ?.let { body.substring(it.range.last + 1).trim() }
    val party = if (memberDetails == null && bankHeading.matches(heading)) null else {
      val row = memberDetails ?: body.trim()
      val layout = partyMethodRow.matchEntire(row) ?: compactPartyRow.matchEntire(row)
        ?: memberDetails?.let(memberPartyRows::matchEntire)
      val partyName = layout?.groupValues?.get(1)?.trim() ?: memberDetails
        ?.takeIf { direction == "출금" }?.let(memberAutomaticDebitRows::matchEntire)
        ?.groupValues?.get(1)?.trim()?.takeUnless {
          it.replace(" ", "") in missingAutomaticDebitParty ||
            FinancialNotificationParser.hasSensitivePaymentLabel(it, includeAdditionalPasswordLabels = true)
        }
      safeParty(partyName)
    }
    val time = (labeledTime.findAll(body).map { it.groupValues[1] } +
      listOfNotNull(match?.value?.let { timeToken.find(it)?.value }).asSequence()).distinct().singleOrNull().orEmpty()
    val instrument = checkCardDebit.find(details)?.groupValues?.get(1)?.takeIf {
      direction == "출금" && it.replace(",", "").toLongOrNull() == amount
    }?.let { PaymentInstrument.KB_CHECK_CARD }
    return CashPreview(if (direction == "입금") "income" else "expense", amount, party, hint, time, receivedAt,
      paymentInstrument = instrument)
  }

  /** Called only after movement() found no record; a balance never supplies a missing amount. */
  fun isIncompleteCompletion(title: String, body: String): Boolean {
    if (!bankHeading.matches(title.trim())) return false
    val lines = body.trim().lines().map { it.trim() }
    val facts = if (balance.matches(lines.last())) lines.dropLast(1) else lines
    return when (facts.size) {
      1 -> directionCompleted.matches(facts[0])
      2 -> accountCompleted.matches(facts[0]) && labeledAmount.matches(facts[1])
      else -> false
    }
  }

  internal fun safeParty(value: String?) = value?.takeIf { it.length in 1..80 &&
    !privateNumber.containsMatchIn(it) && !directionWord.containsMatchIn(it) && !it.contains("잔액") &&
    it.any(Char::isLetter) && it.split(' ').none { part -> part.endsWith("님") } &&
    !bareMethod.matches(it) && !wonAmount.matches(it) && !nonName.containsMatchIn(it) &&
    !ownerLabel.containsMatchIn(it) && !emailLike.containsMatchIn(it) &&
    !it.contains(':') && !it.contains('：') &&
    it.none { ch -> ch.isISOControl() || Character.getType(ch) == Character.FORMAT.toInt() } }

  private fun bodyFact(rawBody: String, available: MatchResult?): Pair<String, String>? {
    val body = available?.let { rawBody.removeRange(it.range) } ?: rawBody
    body.lineSequence().mapNotNull { forward.matchEntire(it.trim()) }.singleOrNull()
      ?.let { return it.groupValues[1] to it.groupValues[2] }
    completedReverse.find(body)?.let { return it.groupValues[2] to it.groupValues[1] }
    if (available != null) body.lineSequence().mapNotNull { debitMethodRow.matchEntire(it.trim()) }.singleOrNull()
      ?.let { return "출금" to it.groupValues[1] }
    // An unlabeled application heading cannot by itself turn a balance into a transaction.
    if (!balance.containsMatchIn(body)) return null
    val details = balance.replace(body, " ")
    val row = afterDirection.find(details) ?: return null
    return row.groupValues[1] to row.groupValues[2]
  }
  private val bodyPattern = Regex("^[^\\s]{1,20} (?:((?:[0-9]{4}/)?[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}) )?([0-9*]{2,8}-[0-9*]{2,8}-[0-9*]{2,8}) ([^\\r\\n]{1,80})\\n(체크카드출금|오픈뱅킹출금|전자금융출금|전자금융입금) ($MONEY) 잔액(?:0|$MONEY)$")
  /** @param title 제목 @param body 확장 본문 우선의 한 본문 @param receivedAt 수신 시각. 원문은 보관하지 않는다. */
  fun parse(title: String, body: String, receivedAt: Long): CashPreview? {
    if (title.length > 100 || body.length > 2048 || receivedAt <= 0) return null
    if (Regex("인증번호|일회용|OTP|광고|승인|취소|예정", RegexOption.IGNORE_CASE).containsMatchIn("$title $body")) return null
    val head = titlePattern.matchEntire(title) ?: return null
    val row = bodyPattern.matchEntire(body.replace("\r\n", "\n")) ?: return null
    // 잘못되거나 없는 시각은 금액/방향 판독까지 버리지 않는다. 전달 후 strict 시각 변환에서 확인 필요로 남긴다.
    val hint = row.groupValues[2]
    val counterparty = row.groupValues[3].trim()
    if (!hint.contains('*') || !hint.any { it.isDigit() } || counterparty.isEmpty() || counterparty.any { it.isISOControl() }) return null
    val income = head.groupValues[1] == "입금"
    if (income != row.groupValues[4].endsWith("입금")) return null
    val amount = head.groupValues[2].replace(",", "").toLongOrNull() ?: return null
    if (amount !in 1..999999999999L || row.groupValues[5].replace(",", "").toLongOrNull() != amount) return null
    return CashPreview(if (income) "income" else "expense", amount, safeParty(counterparty), hint,
      row.groupValues[1], receivedAt, paymentInstrument =
        PaymentInstrument.KB_CHECK_CARD.takeIf { row.groupValues[4] == "체크카드출금" })
  }
}
