package com.accountbook.notificationaccess

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URL
import java.security.cert.Certificate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

private class FakeHttps(url: URL, val code: Int = 200, val body: String = "{}",
  val response: (() -> Int)? = null, val read: (() -> InputStream)? = null,
  val onDisconnect: () -> Unit = {}) : HttpsURLConnection(url) {
  val written = ByteArrayOutputStream()
  var disconnected = false
  override fun connect() {}
  override fun disconnect() { disconnected = true; onDisconnect() }
  override fun usingProxy() = false
  override fun getCipherSuite() = "TLS_TEST_ONLY"
  override fun getLocalCertificates(): Array<Certificate>? = null
  override fun getServerCertificates(): Array<Certificate> = emptyArray()
  override fun getResponseCode() = response?.invoke() ?: code
  override fun getContentType() = "application/json"
  override fun getContentLength() = -1 // Also exercise unknown-length chunked responses.
  override fun getOutputStream() = written
  override fun getInputStream() = read?.invoke() ?: ByteArrayInputStream(body.toByteArray())
  override fun getErrorStream() = inputStream
}

/** Collects the body exactly as serialized by the app without opening a socket. */
fun captureSyntheticPost(event: CaptureEvent): org.json.JSONObject {
  val origin = "https://example.test"
  val session = BackgroundCaptureSession.create(origin, "A".repeat(43),
    "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", 1, 1, origin)
  val timeNeedsReview = NotificationClock.transactionTime(event.localTime, event.receivedAt) == null
  val receipt = """{"eventId":"${event.eventId}","transactionId":"44444444-4444-4444-8444-444444444444","timeNeedsReview":$timeNeedsReview}"""
  val connection = FakeHttps(URL(origin), body = receipt)
  check(BackgroundHttpsTransport { connection }.send(session, event) { true } == "stored")
  check(connection.requestMethod == "POST")
  return org.json.JSONObject(connection.written.toString("UTF-8"))
}

/** Runs the real HTTP adapter against controlled connections, never real credentials/network. */
fun checkBackgroundTransport() {
  val session = BackgroundCaptureSession.create("https://example.test", "A".repeat(43),
    "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", 1, 1, "https://example.test")
  val bankSession = BackgroundCaptureSession.create(session.origin, session.token, session.userId,
    session.deviceId, 1, 1, session.origin, "com.kakaobank.channel")
  val event = CaptureEvent("33333333-3333-4333-8333-333333333333", "com.android.shell", "expense",
    19800, "synthetic", "", 1793768400000L)
  val receipt = """{"eventId":"${event.eventId}","transactionId":"44444444-4444-4444-8444-444444444444","timeNeedsReview":true,"status":"stored"}"""
 val parsed = (NotificationSourceParser.decide("com.kbstar.kbbank", "입금 5,000원", "타행입금 5,000원",event.receivedAt) as? CashDecision.Record)?.preview
 check(parsed != null) { "KB movement never reached transport" }
 val minimal = CaptureEvent.from("com.kbstar.kbbank",parsed).copy(eventId=event.eventId)
 val posted = FakeHttps(URL("https://example.test"),body=receipt)
 check(BackgroundHttpsTransport { posted }.send(session,minimal){true} == "stored")
 val json = org.json.JSONObject(posted.written.toString("UTF-8"))
 check(json.getString("type")=="income" && json.getLong("amountKrw")==5000L)
 check(json.has("counterpartyName") && json.isNull("counterpartyName") && !json.has("accountSuffix"))
 check(!json.has("transactionTime") && !json.toString().contains("타행입금"))
  val pilotPost = FakeHttps(URL("https://example.test"), body = receipt)
  check(BackgroundHttpsTransport(pilot = true) { pilotPost }.send(bankSession,
    event.copy(paymentInstrument = PaymentInstrument.TOSS_BANK)) { true } == "stored")
  check(!org.json.JSONObject(pilotPost.written.toString("UTF-8")).has("paymentInstrument")) {
    "Even a constructed pilot event must not add metadata outside the current consent"
  }
  for ((source, title, text) in listOf(
    Triple("com.kakaobank.channel", "입금 5,000원", "111-2222-3333 → 입출금통장(1234)"),
    Triple("viva.republica.toss", "5,000원 출금", "내 토스뱅크 통장 → test@example.test"),
    Triple("com.kakaobank.channel", "출금 5,000원", "입출금통장(1234) → 가상상대 010.1234.5678"),
    Triple("viva.republica.toss", "5,000원 입금", "가상상대 ０１０．１２３４．５６７８ → 내 토스뱅크 통장"),
  )) {
    val result = NotificationSourceParser.parse(source, title, text, event.receivedAt)
    val minimalEvent = CaptureEvent.from(source, checkNotNull(result)).copy(eventId=event.eventId)
    lateinit var wire: FakeHttps
    check(BackgroundHttpsTransport { url -> FakeHttps(url, body=receipt).also { wire = it } }
      .send(session, minimalEvent){true} == "stored")
    val body = wire.written.toString("UTF-8")
    check(org.json.JSONObject(body).isNull("counterpartyName"))
    check(listOf("111-2222-3333", "test@example.test", "010.1234.5678", "０１０．１２３４．５６７８").none(body::contains))
  }
  for (failure in listOf("lost", "server", "timeout")) {
    val connections = mutableListOf<FakeHttps>()
    val transport = BackgroundHttpsTransport { url ->
      val connection = if (connections.isEmpty()) when(failure) {
        "server" -> FakeHttps(url, 503, """{"code":"UNAVAILABLE"}""")
        "timeout" -> FakeHttps(url, response={ throw java.net.SocketTimeoutException("synthetic") })
        else -> FakeHttps(url, response={ throw IOException("synthetic response lost") })
      } else FakeHttps(url, body=receipt)
      connections.add(connection); connection
    }
    check(transport.send(session,event){true} == "stored")
    check(connections.map{it.requestMethod} == listOf("POST","GET"))
    check(connections[1].url.path.endsWith("/${event.eventId}"))
    check(connections.all{!it.instanceFollowRedirects && !it.useCaches && it.disconnected})
    check(!connections[0].written.toString().contains("sessionToken"))
  }
  // A redirect never follows Location, and an oversized chunked reply cannot be parsed.
  for (code in listOf(302,200)) {
    val connections=mutableListOf<FakeHttps>()
    val transport=BackgroundHttpsTransport { url -> FakeHttps(url,code, "x".repeat(16385)).also{connections.add(it)} }
    check(runCatching{transport.verify(session){true}}.isFailure)
    check(connections.size == 1 && connections.single().disconnected)
    check(!connections.single().instanceFollowRedirects)
  }
  val expired=BackgroundHttpsTransport { url -> FakeHttps(url,401,"""{"code":"AUTH_SESSION_REFRESH_REQUIRED"}""") }
  val checks=mutableListOf<String>()
  val disallowed=BackgroundHttpsTransport(pilot=true) { url ->
    checks.add(url.path)
    FakeHttps(url,503,"""{"code":"UNAVAILABLE"}""")
  }
  check(runCatching { disallowed.verify(bankSession){true} }.getOrNull()!=true)
  check(checks == listOf("/api/native/notification-transactions/pilot"))
  val controlCalls=mutableListOf<FakeHttps>()
  var replySource = "com.kakao.talk"
  val manual=BackgroundHttpsTransport(pilot=true) { url ->
    val body=when {
      url.path.endsWith("auth/session") -> """{"authenticated":true,"userId":"${session.userId}","deviceId":"${session.deviceId}"}"""
      url.path.endsWith("collector/consent") -> """{"state":"granted","version":1,"noticeVersion":"notification-background-v4"}"""
      url.path.endsWith("collector") -> """{"state":"active_here","version":1}"""
      else -> """{"eligible":true,"closed":true,"remainingMs":3500,"sourceApp":"$replySource"}"""
    }
    FakeHttps(url,body=body).also { controlCalls.add(it) }
  }
  check(runCatching { manual.begin(session){true} }.getOrNull() != true) { "A messenger app returned by the pilot API must not open a live window on the handset" }
  check(controlCalls.isEmpty())
  for (unwanted in listOf("com.kakao.talk", "viva.republica.toss", "")) {
    replySource = unwanted
    check(!manual.begin(bankSession){true})
    check(bankSession.pilotDeadline == Long.MAX_VALUE)
  }
  replySource = "com.kakaobank.channel"
  val started=System.nanoTime()/1000000
  check(manual.begin(bankSession){true})
  check(bankSession.pilotDeadline in (started+1)..(System.nanoTime()/1000000+3500))
  manual.closePilot(bankSession)
  check(controlCalls.takeLast(2).map { it.requestMethod } == listOf("POST","DELETE"))
  check(org.json.JSONObject(controlCalls[controlCalls.lastIndex - 1].written.toString()).getString("sourceApp") == "com.kakaobank.channel")
  check(controlCalls.last().written.toString()=="{}")
  replySource = "viva.republica.toss"
  val beforeWrongSource = controlCalls.size
  check(!manual.verify(bankSession){true})
  check(controlCalls.size == beforeWrongSource + 1)
  check(runCatching{expired.verify(session){true}}.exceptionOrNull() is BackgroundAuthenticationExpired)
  // Cancel while a response is delayed. A stopped generation cannot query a receipt.
  val entered=CountDownLatch(1);val released=CountDownLatch(1)
  val current=java.util.concurrent.atomic.AtomicBoolean(true)
  val count=java.util.concurrent.atomic.AtomicInteger()
  val cancelTransport=BackgroundHttpsTransport { url ->
    count.incrementAndGet()
    FakeHttps(url,body=receipt,response={entered.countDown();released.await(3,TimeUnit.SECONDS);200},onDisconnect={released.countDown()})
  }
  val worker=Thread { runCatching{cancelTransport.send(session,event){current.get()}} }
  worker.start();check(entered.await(2,TimeUnit.SECONDS));current.set(false);cancelTransport.cancel();worker.join(3000)
  check(!worker.isAlive && count.get()==1)
  // A late old response may finish after a new connection is installed. It must not clear/cancel that connection.
  val oldEntered=CountDownLatch(1);val oldRelease=CountDownLatch(1);val newEntered=CountDownLatch(1);val newRelease=CountDownLatch(1)
  val oldCurrent=java.util.concurrent.atomic.AtomicBoolean(true);val serial=java.util.concurrent.atomic.AtomicInteger()
  val overlap=BackgroundHttpsTransport { url ->
    if(serial.incrementAndGet()==1) FakeHttps(url,response={oldEntered.countDown();oldRelease.await(4,TimeUnit.SECONDS);200})
    else FakeHttps(url,response={newEntered.countDown();newRelease.await(4,TimeUnit.SECONDS);200},onDisconnect={newRelease.countDown()})
  }
  val old=Thread{runCatching{overlap.verify(session){oldCurrent.get()}}};old.start();check(oldEntered.await(2,TimeUnit.SECONDS))
  oldCurrent.set(false);overlap.cancel()
  val newer=Thread{runCatching{overlap.verify(session){true}}};newer.start();check(newEntered.await(2,TimeUnit.SECONDS))
  oldRelease.countDown();old.join(2000);overlap.cancel();newer.join(2000)
  check(!old.isAlive && !newer.isAlive && newRelease.count==0L)
  // The wall-clock watchdog disconnects even when a peer never produces a response.
  val timedOut=CountDownLatch(1)
  val watchdog=BackgroundHttpsTransport {url->FakeHttps(url,response={timedOut.await(4,TimeUnit.SECONDS);throw IOException("closed")},onDisconnect={timedOut.countDown()})}
  val began=System.nanoTime();check(runCatching{watchdog.verify(session){true}}.isFailure)
  check(timedOut.count==0L && (System.nanoTime()-began)/1_000_000 < 4000)
  println("PASS: HTTPS adapter loss/receipt/redirect/size/timeout/cancel/late-response checks")
}
