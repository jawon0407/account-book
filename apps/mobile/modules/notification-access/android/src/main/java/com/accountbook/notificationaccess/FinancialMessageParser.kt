package com.accountbook.notificationaccess

/** Conversation-view formats, exercised only via the synthetic source. A sender label is not authentication. */
internal object FinancialMessageParser {
  private const val DATE_TIME = """[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}"""
  private const val NH_ACCOUNT = """[0-9]{3}-\*{4}-[0-9]{4}-[0-9]{2}"""
  private const val MG_ACCOUNT = """[0-9]{6}\*{2}[0-9]"""
  private const val PARTY = """[가-힣A-Za-z(][가-힣A-Za-z0-9().&· -]{0,79}"""
  private const val BALANCE = """잔액 *(?:0|$POSITIVE_KRW)원"""
  private data class Format(val pattern: Regex, val direction: String, val amount: Int, val party: Int, val time: Int)
  // Numbered groups also work on API 24/25 (no Matcher.group(String) dependency).
  private val nhSchemas = listOf(
    Format(Regex("""농협 입금 *($POSITIVE_KRW)원 ($DATE_TIME) $NH_ACCOUNT ($PARTY) $BALANCE"""), "income", amount=1, party=3, time=2),
    Format(Regex("""농협 *($DATE_TIME) $NH_ACCOUNT 자동출금 *($POSITIVE_KRW)원\((UMS수수료)\) $BALANCE"""), "expense", amount=2, party=3, time=1),
  )
  private val mgSchemas = listOf(
    Format(Regex("""<새마을금고> *$MG_ACCOUNT ($PARTY) 출금 *($POSITIVE_KRW) $BALANCE ($DATE_TIME)"""), "expense", amount=2, party=1, time=3),
    Format(Regex("""\[새마을금고\] ([0-9]{4})-([0-9]{2})[0-9]{2}-\*{4}-([0-9]) (입출금알림수수료) ($POSITIVE_KRW)원 출금 \1\2\*{2}\3 ($DATE_TIME) $BALANCE"""), "expense", amount=5, party=4, time=6),
  )
  private val spacing = Regex("""[ \r\n]+""")
  private val unsafeParty = Regex("""(?:입금|출금|잔액) *[0-9]|[0-9](?:[ -]*[0-9]){6}""")
  private val nhCashHint = Regex("""^농협(?: 입금 *[0-9]| *$DATE_TIME $NH_ACCOUNT 자동출금 *[0-9])""")
  private val mgCashHint = Regex("""출금 *[0-9]|[0-9]원 출금""")

  /** null = not this profile. A partial cash notice gives a count, never an event or raw text. */
  fun decide(title: String, body: String, receivedAt: Long): CashDecision? {
    if (title != "NH농협" && title != "MG새마을금고") return null
    val line = body.removePrefix("[Web발신]").replace(spacing, " ").trim(' ')
    val schemas = if (title == "NH농협") nhSchemas else mgSchemas
    for (format in schemas) {
      val fields = format.pattern.matchEntire(line)?.groupValues ?: continue
      val party = fields[format.party].trimEnd()
      val time = fields[format.time]
      if (unsafeParty.containsMatchIn(party) || !possibleMonthDayTime(time)) return CashDecision.ReviewFormat
      val amount = fields[format.amount].replace(",", "").toLong()
      // No sufficiently reliable trailing account identifier in these message profiles.
      return CashDecision.Record(CashPreview(format.direction, amount, party, "",
        time, receivedAt, "financial-message-v1"))
    }
    val hasCashHint = if (title == "NH농협") nhCashHint.containsMatchIn(line)
      else (line.startsWith("<새마을금고>") || line.startsWith("[새마을금고]")) && mgCashHint.containsMatchIn(line)
    return if (hasCashHint) CashDecision.ReviewFormat else CashDecision.Ignore
  }

  /** DATE_TIME has already fixed the field widths. Feb 29 is possible without inferring a year. */
  private fun possibleMonthDayTime(text: String): Boolean {
    val lastDay = when (text.substring(0, 2).toInt()) {
      2 -> 29
      4, 6, 9, 11 -> 30
      1, 3, 5, 7, 8, 10, 12 -> 31
      else -> return false
    }
    return text.substring(3, 5).toInt() in 1..lastDay &&
      text.substring(6, 8).toInt() in 0..23 && text.substring(9, 11).toInt() in 0..59
  }
}
