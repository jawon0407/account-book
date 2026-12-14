package com.accountbook.notificationaccess

import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone

/** Minute precision. Search transitions only when wall-time offsets disagree.
 * This deliberately uses java.util APIs available on Android 7. */
internal object BillCalendar {
  private val validZones = TimeZone.getAvailableIDs().toSet()
  fun validZone(zone: String) = zone in validZones
  fun dayAt(now: Long, zone: String): String {
    require(validZone(zone))
    val c = GregorianCalendar(TimeZone.getTimeZone(zone),Locale.ROOT).apply {timeInMillis=now}
    return String.format(Locale.ROOT,"%04d-%02d-%02d",c.get(Calendar.YEAR),c.get(Calendar.MONTH)+1,c.get(Calendar.DAY_OF_MONTH))
  }
  fun nextAt(day: String, hour: Int, minute: Int, zone: String, now: Long): Long? {
    require(validZone(zone) && hour in 0..23 && minute in 0..59 && day.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")))
    if (day < dayAt(now,zone)) return null
    val parts=day.split('-').map {it.toInt()}
    val wall=GregorianCalendar(TimeZone.getTimeZone("UTC"),Locale.ROOT).apply {
      clear(); isLenient=false; set(parts[0],parts[1]-1,parts[2],hour,minute)
    }.timeInMillis
    val tz=TimeZone.getTimeZone(zone)
    val early=tz.getOffset(wall-86_400_000L); val late=tz.getOffset(wall+86_400_000L)
    val matching=listOf(early,late).distinct().map {wall-it}.filter {it+tz.getOffset(it)==wall}
    val at=matching.minOrNull() ?: run {
      // Gap: use the first valid minute, not e.g. 03:30 for nonexistent 02:30.
      val begin=wall-maxOf(early,late)
      generateSequence(begin){it+60_000L}.take(1+kotlin.math.abs(late-early)/60_000)
        .firstOrNull {it+tz.getOffset(it)>=wall} ?: return null
    }
    if (dayAt(at,zone)!=day) return null // a whole skipped civil day
    return maxOf(at,now)
  }
}
