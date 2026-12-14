package com.accountbook.notificationaccess

import java.net.URI
import java.util.UUID

/** 메모리 전용 전송 자격. toString에 비밀 토큰을 포함하지 않고 JSON/디스크로 직렬화하지 않는다. */
class BackgroundCaptureSession private constructor(
  val origin: String, val token: String, val userId: String, val deviceId: String,
  val collectorVersion: Int, val consentVersion: Int, val pilotSource: String?
) {
  @Volatile var pilotDeadline: Long = Long.MAX_VALUE
    private set
  fun bindPilot(requestedAt:Long,remainingMs:Long) {
    require(remainingMs in 1..600000); pilotDeadline=minOf(pilotDeadline,requestedAt+remainingMs)
  }
  override fun toString() = "BackgroundCaptureSession(redacted)"
  companion object {
    /** @param origin 빌드에 고정한 HTTPS 서버와 정확히 일치해야 한다. 나머지는 검증된 로그인 세션 값이다. */
    fun create(origin: String, token: String, userId: String, deviceId: String,
      collectorVersion: Int, consentVersion: Int, expectedOrigin: String, pilotSource: String? = null): BackgroundCaptureSession {
      val uri = URI(origin)
      require(origin == expectedOrigin && uri.scheme == "https" && uri.host != null &&
        uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null && uri.rawPath.isNullOrEmpty())
      require(Regex("^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$").matches(token))
      require(UUID.fromString(userId).toString() == userId && UUID.fromString(deviceId).toString() == deviceId)
      require(collectorVersion > 0 && consentVersion > 0)
      require(pilotSource == null || pilotSource in NotificationSourceParser.bankPackages)
      return BackgroundCaptureSession(origin, token, userId, deviceId, collectorVersion, consentVersion, pilotSource)
    }
  }
}
