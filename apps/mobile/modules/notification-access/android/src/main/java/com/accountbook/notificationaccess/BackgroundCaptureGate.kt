package com.accountbook.notificationaccess

/** 네트워크/Android와 분리한 실행 세대·5초 판독 경계. 토큰과 알림 원문은 보관하지 않는다. */
class BackgroundCaptureGate(private val elapsed: () -> Long) {
  data class Ticket(val generation: Long, val deadline: Long)
  private var generation = 0L
  private var enabled = false
  private var connected = false
  private var collector = 0
  private var consent = 0

  @Synchronized fun connection(value: Boolean) { connected = value; if (!value) stop() }
  @Synchronized fun start(collectorVersion: Int, consentVersion: Int): Long {
    stop()
    if (!connected || collectorVersion < 1 || consentVersion < 1) return -1
    collector = collectorVersion; consent = consentVersion; enabled = true
    return generation
  }
  @Synchronized fun stop() { generation++; enabled = false; collector = 0; consent = 0 }
  /** 알림 도착 시점으로 고정한다. 큐·브리지·서버 지연으로 판독 가능 시간이 늘어나지 않는다. */
  @Synchronized fun ticket(arrivedAt: Long): Ticket? {
    if (!enabled || !connected || arrivedAt < 0 || arrivedAt > elapsed() || elapsed() - arrivedAt >= 5000) return null
    return Ticket(generation, arrivedAt + 5000)
  }
  @Synchronized fun permits(ticket: Ticket, collectorVersion: Int, consentVersion: Int): Boolean =
    current(ticket.generation) && elapsed() < ticket.deadline && collectorVersion == collector && consentVersion == consent
  @Synchronized fun current(run: Long): Boolean = enabled && connected && run == generation
  @Synchronized fun running(): Boolean = enabled && connected
}
