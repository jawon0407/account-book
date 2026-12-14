package com.accountbook.notificationaccess

fun checkBillCalendar() {
  fun epoch(value:String)=java.time.Instant.parse(value).toEpochMilli()
  val before=epoch("2026-01-01T00:00:00Z")
  check(BillCalendar.nextAt("2026-03-08",2,35,"America/New_York",before)==epoch("2026-03-08T07:00:00Z"))
  check(BillCalendar.nextAt("2026-11-01",1,30,"America/New_York",before)==epoch("2026-11-01T05:30:00Z"))
  val evening=epoch("2026-05-11T12:00:00Z")
  check(BillCalendar.nextAt("2026-05-11",9,0,"Asia/Seoul",evening)==evening)
  check(BillCalendar.nextAt("2026-05-10",9,0,"Asia/Seoul",evening)==null)
  check(BillCalendar.nextAt("2026-05-12",9,0,"Asia/Seoul",evening)==epoch("2026-05-12T00:00:00Z"))
  check(runCatching {BillCalendar.nextAt("2026-02-30",9,0,"UTC",before)}.isFailure)
}
