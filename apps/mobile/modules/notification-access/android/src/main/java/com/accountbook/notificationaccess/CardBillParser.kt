package com.accountbook.notificationaccess

import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone

/** The encrypted receipt exists. A retry must use only its digest. */
internal class BillReservationPending : Exception()

/** A rejected OS job is repairable; a failed scoped vault mutation is not safe to keep using. */
internal inline fun maintainBillScope(clear:()->Unit, update:()->Unit) {
  try {update()} catch(pending:BillReservationPending){throw pending}
  catch(e:Exception){clear();throw e}
}

/** Called only after a successful vault commit, or for a known durable receipt. */
internal inline fun reserveStoredBill(submit: () -> Boolean) {
  val accepted = try { submit() } catch (_: Exception) { false }
  if (!accepted) throw BillReservationPending()
}

data class BillNotice(val issuer: String, val dueDate: String, val amountKrw: Long)

/** No bearer, source text, or account number crosses the reminder boundary. Null zone = off. */
interface SyntheticBillTarget {
  fun enabledZone(userId: String, deviceId: String, collector: Int, consent: Int): String?
  fun accept(userId: String, deviceId: String, collector: Int, consent: Int, eventKey: String, bill: BillNotice)
  fun repair(userId: String, deviceId: String, collector: Int, consent: Int, eventKey: String)
}

/** One synthetic statement layout. Never guesses a year from a balance, reference date or posting year alone. */
internal object CardBillParser {
  private const val WON = """([1-9][0-9]{0,18}|[1-9][0-9]{0,2}(?:,[0-9]{3}){1,6})"""
  private val header = Regex("""(?:\[NH농협카드\] *(?:[0-9]{3,4} [가-힣*]{2,8}님 +)?)?(?:(\d{4})년 +)?(\d{1,2})월 +(\d{1,2})일 +결제예정금액 안내""")
  private val amount = Regex("""(?:■ *)?결제금액 *: *${WON}원(?: *\(포인트 [0-9,]+\))?""")
  private val basis = Regex("""(?:■ *)?기준일 *: *\d{1,2}월 +\d{1,2}일""")
  private val blocked = Regex("""인증|일회용|OTP|광고|승인|[.…]{3}|…""", RegexOption.IGNORE_CASE)
  private val zones by lazy { TimeZone.getAvailableIDs().toSet() }
  private val serviceFooter = Regex("""※ *고객센터 +[0-9]{4}-[0-9]{4}""")
  private val footers = setOf(
    "※ 매출취소 시 결제계좌에서 당일 출금되지 않을 수 있습니다.",
    "※ 기준일 이후 선결제, 매출취소 발생시 실제 결제금액은 달라질 수 있습니다.",
    "※ 결제계좌 개설기관의 영업마감시간(16시)이후 결제계좌에 입금된 금액에 대해서는 결제계좌 개설기관의 사정에 따라 당일 출금되지 못하여 연체로 처리될 수 있으므로 유의하시기 바랍니다."
  )

  fun parse(title: String, body: String, receivedAtMs: Long, zoneId: String): BillNotice? {
    if (title != "NH농협카드" || body.length !in 1..2048 || receivedAtMs <= 0 ||
      zoneId !in zones || blocked.containsMatchIn(body)) return null
    val lines = body.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
    // The expanded card may repeat the amount as a summary. It must agree with the labelled detail.
    val start = if (lines.firstOrNull() == "카드결제금액") 2 else 0
    val h = lines.getOrNull(start)?.let(header::matchEntire) ?: return null
    val money = lines.getOrNull(start + 1)?.let(amount::matchEntire)?.groupValues?.get(1)
      ?.replace(",", "")?.toLongOrNull() ?: return null
    if (start == 2 && !Regex("""${WON}원""").matches(lines[1])) return null
    if (start == 2 && lines[1].dropLast(1).replace(",", "").toLongOrNull() != money) return null
    if (lines.getOrNull(start + 2)?.let(basis::matches) != true) return null
    if (lines.drop(start + 3).any { it !in footers && !serviceFooter.matches(it) }) return null
    val received = GregorianCalendar(TimeZone.getTimeZone(zoneId), Locale.ROOT).apply { timeInMillis = receivedAtMs }
    val today = civil(received.get(Calendar.YEAR), received.get(Calendar.MONTH) + 1, received.get(Calendar.DAY_OF_MONTH)) ?: return null
    val end = (today.clone() as Calendar).apply { add(Calendar.DATE, 45) }
    val explicit = h.groupValues[1].toIntOrNull()
    val month = h.groupValues[2].toInt()
    val day = h.groupValues[3].toInt()
    val years = explicit?.let { listOf(it) } ?: (today.get(Calendar.YEAR)..end.get(Calendar.YEAR)).toList()
    val due = years.mapNotNull { civil(it, month, day) }.singleOrNull {
      it >= today && (explicit != null || it <= end)
    } ?: return null
    return BillNotice(title, String.format(Locale.ROOT, "%04d-%02d-%02d", due.get(Calendar.YEAR), month, day), money)
  }

  private fun civil(year: Int, month: Int, day: Int): Calendar? =
    GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT).apply {
      clear(); isLenient = false; set(year, month - 1, day)
    }.takeIf { runCatching { it.timeInMillis }.isSuccess }
}
