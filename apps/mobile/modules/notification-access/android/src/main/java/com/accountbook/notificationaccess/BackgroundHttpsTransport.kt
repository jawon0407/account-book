package com.accountbook.notificationaccess

import org.json.JSONObject
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection

/** 고정 HTTPS origin만 호출한다. 리다이렉트·TLS 우회·쿠키·POST 재시도·본문 로깅은 없다. */
class BackgroundHttpsTransport(
  private val pilot: Boolean = false,
  private val elapsed: ()->Long = { System.nanoTime()/1_000_000 },
  private val open: (URL) -> HttpsURLConnection = { it.openConnection() as HttpsURLConnection }
) : BackgroundNotificationTransport {
  private var active: HttpsURLConnection? = null
  @Synchronized override fun cancel() { active?.disconnect(); active = null }

  override fun begin(session:BackgroundCaptureSession,current:()->Boolean):Boolean {
    if (!pilot) return verify(session,current)
    val source = session.pilotSource ?: return false
    if (!verifyAuthority(session,current)) return false
    val before = elapsed()
    val result = request(session,"notification-transactions/pilot","POST",JSONObject().put("sourceApp", source),current)
    if (!matchesPilot(result, source)) return false
    session.bindPilot(before,result.getLong("remainingMs"))
    return current() && elapsed()<session.pilotDeadline
  }
  override fun closePilot(session:BackgroundCaptureSession) {
    // Do not allow a new start to replace/cancel the close request on the shared connection.
    check(BackgroundHttpsTransport(open=open).request(session,"notification-transactions/pilot","DELETE",JSONObject()){true}.getBoolean("closed"))
  }

  override fun verify(session: BackgroundCaptureSession, current: () -> Boolean): Boolean {
    if (pilot) {
      val source = session.pilotSource ?: return false
      if (!matchesPilot(request(session,"notification-transactions/pilot",current=current), source)) return false
    }
    return verifyAuthority(session,current)
  }
  private fun matchesPilot(result: JSONObject, source: String) =
    result.getBoolean("eligible") && result.getString("sourceApp") == source
  private fun verifyAuthority(session:BackgroundCaptureSession,current:()->Boolean):Boolean {
    try {
    val identity = request(session, "auth/session", current = current)
    if (!identity.getBoolean("authenticated") || identity.getString("userId") != session.userId ||
        identity.getString("deviceId") != session.deviceId) return false
    val collector = request(session, "collector", current = current)
    if (collector.getString("state") != "active_here" || collector.getInt("version") != session.collectorVersion) return false
    val consent = request(session, "collector/consent", current = current)
    return consent.getString("state") == "granted" && consent.getInt("version") == session.consentVersion &&
      consent.getString("noticeVersion") == "notification-background-v4" && current()
    } catch (error: HttpFailure) {
      if (error.status == 401 && error.code in setOf("AUTH_SESSION_REFRESH_REQUIRED", "AUTH_SESSION_EXPIRED"))
        throw BackgroundAuthenticationExpired()
      throw error
    }
  }

  override fun send(session: BackgroundCaptureSession, event: CaptureEvent, current: () -> Boolean): String {
    val transactionTime = NotificationClock.transactionTime(event.localTime, event.receivedAt)
    val payload = JSONObject().put("eventId", event.eventId).put("sourceApp", event.sourceApp)
      .put("parserVersion", event.parserVersion).put("type", event.direction).put("amountKrw", event.amount)
      .put("counterpartyName", event.counterpartyName ?: JSONObject.NULL).put("receivedAt", NotificationClock.utc(event.receivedAt))
      .put("collectorVersion", session.collectorVersion).put("consentVersion", session.consentVersion)
    event.accountSuffix?.let { payload.put("accountSuffix", it) }
    if (!pilot && session.pilotSource == null)
      event.paymentInstrument?.let { payload.put("paymentInstrument", it.wireValue) }
    event.arrival?.let { payload.put("arrival", JSONObject(it)) }
    transactionTime?.let { payload.put("transactionTime", JSONObject(it)) }
    val response = try { request(session, "notification-transactions", "POST", payload, current) }
    catch (error: HttpFailure) {
      if (error.status == 409 && error.code == "LEDGER_TIME_SETUP_REQUIRED") return "time_setup_required"
      if (error.status == 409 && error.code == "LEDGER_TIME_REVIEW_REQUIRED") return "time_review_required"
      if (error.status < 500) return "delivery_unconfirmed"
      receipt(session, event.eventId, current)
    } catch (_: Exception) { receipt(session, event.eventId, current) }
    if (!current() || response.getString("eventId") != event.eventId ||
        response.getBoolean("timeNeedsReview") != (transactionTime == null)) return "delivery_unconfirmed"
    val status = response.optString("status", "stored")
    if (status !in setOf("stored", "linked", "review", "discarded")) return "delivery_unconfirmed"
    if (status == "review" || status == "discarded") {
      if (!response.isNull("transactionId")) return "delivery_unconfirmed"
    } else {
      val id = response.getString("transactionId")
      if (UUID.fromString(id).toString() != id) return "delivery_unconfirmed"
    }
    return status
  }
  /** 불확실한 쓰기는 같은 ID 결과를 한 번만 읽는다. 원래 쓰기를 재전송하지 않는다. */
  private fun receipt(session: BackgroundCaptureSession, eventId: String, current: () -> Boolean): JSONObject =
    request(session, "notification-transactions/$eventId", current = current)

  private class HttpFailure(val status: Int, val code: String) : Exception("CAPTURE_HTTP_FAILURE")
  private fun request(session: BackgroundCaptureSession, path: String, method: String = "GET",
    payload: JSONObject? = null, current: () -> Boolean): JSONObject {
    check(current())
    // URLConnection can inherit a process-wide cookie handler. Do not silently
    // send browser cookies on the bearer-only native channel.
    check(java.net.CookieHandler.getDefault() == null)
    val connection = open(URL("${session.origin}/api/native/$path"))
    synchronized(this) { check(current()); active = connection }
    val deadline = System.nanoTime() + 2_500_000_000L
    val timeout = java.util.Timer(true)
    timeout.schedule(object : java.util.TimerTask() { override fun run() { connection.disconnect() } }, 2500)
    try {
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.connectTimeout = 1200
      connection.readTimeout = 1200
      connection.requestMethod = method
      check(current())
      connection.setRequestProperty("Accept", "application/json")
      connection.setRequestProperty("Authorization", "Bearer ${session.token}")
      if (payload != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        val bytes = payload.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= 8192)
        connection.setFixedLengthStreamingMode(bytes.size)
        check(current())
        connection.outputStream.use { it.write(bytes) }
      }
      val status = connection.responseCode
      check(status !in 300..399 && current())
      check(connection.contentType?.lowercase()?.startsWith("application/json") == true)
      check(connection.contentLength <= 16384)
      val stream = if (status in 200..299) connection.inputStream else connection.errorStream
      val bytes = java.io.ByteArrayOutputStream()
      requireNotNull(stream).use { input ->
        val buffer = ByteArray(1024)
        while (true) {
          check(current() && System.nanoTime() < deadline)
          val count = input.read(buffer)
          if (count < 0) break
          check(bytes.size() + count <= 16384)
          bytes.write(buffer, 0, count)
        }
      }
      check(current())
      val value = JSONObject(bytes.toString("UTF-8"))
      if (status !in 200..299) throw HttpFailure(status, value.optString("code", "UNAVAILABLE"))
      return value
    } finally {
      timeout.cancel()
      connection.disconnect()
      synchronized(this) { if (active === connection) active = null }
    }
  }
}
