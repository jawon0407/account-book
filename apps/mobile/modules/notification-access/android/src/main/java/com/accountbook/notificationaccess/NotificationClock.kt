package com.accountbook.notificationaccess

import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** Android 7에서도 사용 가능한 엄격한 한국 은행 시각 변환. 연도 없는 값은 추정하지 않는다. */
object NotificationClock {
  fun utc(milliseconds: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply {
    timeZone = TimeZone.getTimeZone("UTC")
  }.format(java.util.Date(milliseconds))

  fun transactionTime(text: String, receivedAt: Long): Map<String, String>? {
    if (!Regex("^[0-9]{4}/[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}$").matches(text) || receivedAt <= 0) return null
    val format = SimpleDateFormat("yyyy/MM/dd HH:mm", Locale.ROOT).apply {
      isLenient = false
      timeZone = TimeZone.getTimeZone("Asia/Seoul")
    }
    val position = ParsePosition(0)
    val date = format.parse(text, position) ?: return null
    if (position.index != text.length || format.format(date) != text || date.time > receivedAt) return null
    // 과거 DST의 겹치는 시각도 임의의 offset으로 확정하지 않는다.
    if (format.format(java.util.Date(date.time - 3600000)) == text ||
        format.format(java.util.Date(date.time + 3600000)) == text) return null
    return mapOf("occurredAt" to utc(date.time), "precision" to "minute", "sourceTimeZone" to "Asia/Seoul")
  }
}
