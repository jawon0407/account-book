package com.accountbook.notificationaccess
fun checkFinancialFormats(){
 val kakao=FinancialNotificationParser.parse("출금 10,406원","입출금통장(4769) → 합성 상대",1000L)
 check(kakao?.direction=="expense"&&kakao.amount==10406L&&kakao.accountHint=="4769"&&kakao.parserVersion=="kakao-v1")
 val toss=FinancialNotificationParser.parse("10,000원 입금","합성 상대 → 내 토스뱅크 통장",1000L)
 check(toss?.direction=="income"&&toss.accountHint==""&&toss.localTime=="")
 check(FinancialNotificationParser.parse("19,800원 결제","KB국민체크 | 합성 상점(일시불)",1000L)==null)
 check(FinancialNotificationParser.parse("합성 친구","출금 10,000원\n계좌 끝자리 4769\n상대 합성 상대",1000L)==null)
 check(FinancialNotificationParser.parse("[KB국민은행]","출금 10,000원\n계좌 끝자리 4769\n상대 합성 상대",1000L)?.parserVersion=="financial-message-v1")
 check(FinancialNotificationParser.parse("입금 10,000원","입출금통장(4769) → 합성 상대",1000L)==null)
 fun decide(source: String, title: String, body: String) = NotificationSourceParser.decide(source, title, body, 1000L)
 for ((label, expected) in listOf(
   "가상가게 24" to "가상가게 24", "" to null, "  " to null, "111-2222-3333" to null,
   "가상상대 010.1234.5678" to null, "가상상대 ０１０．１２３４．５６７８" to null,
   "가상상대 010-1234-5678" to null, "example@example.test" to null, "잔액 20,000원" to null,
   "가상상대\u200f" to null
 )) {
   for ((source, title, message) in listOf(
     Triple("com.kakaobank.channel", "입금 1,000원", "$label → 입출금통장(4769)"),
     Triple("com.kakaobank.channel", "출금 1,000원", "입출금통장(4769) → $label"),
     Triple("viva.republica.toss", "1,000원 입금", "$label → 내 토스뱅크 통장"),
     Triple("viva.republica.toss", "1,000원 출금", "내 토스뱅크 통장 → $label")
   )) {
     val decision = decide(source,title,message) as? CashDecision.Record
     checkNotNull(decision) { "A missing/suppressed party must not discard confirmed cash movement" }
     val event = CaptureEvent.from(source, decision.preview)
     check(event.counterpartyName == expected && event.amount == 1000L &&
       event.direction == (if (title.contains("입금")) "income" else "expense") &&
       event.accountSuffix == (if(source == "com.kakaobank.channel") "4769" else null)) {
       "The wire party was not minimized independently of amount, direction and suffix"
     }
   }
 }
 val kb = "com.kbstar.kbbank"
 // A completed movement with one missing fact is reviewable, not a ledger entry.
 for (body in listOf("전자금융입금 완료\n잔액 91,000원", "오픈뱅킹출금 완료",
     "계좌 거래 완료\n거래금액 6,700원\n잔액 91,000원", "계좌 거래 완료\r\n거래금액: 6,700원")) {
   check(decide(kb, "KB스타뱅킹", body) == CashDecision.ReviewFormat) { "Missing review for completed movement: $body" }
   check(decide("viva.republica.toss", "KB스타뱅킹", body) == CashDecision.Ignore)
 }
 for (body in listOf("잔액 91,000원", "계좌 거래 완료\n잔액 91,000원",
     "계좌 거래 완료\n거래금액 0원", "계좌 거래 완료\n수수료 300원",
     "전자금융입금 완료 시 안내", "전자금융입금 완료 예정", "카드 승인 완료",
     "전자금융입금 완료\n입금 실패", "계좌 거래 완료\n거래금액 6,700원\n광고")) {
   check(decide(kb, "KB스타뱅킹", body) == CashDecision.Ignore) { "Unexpected review for non-transaction: $body" }
 }
 check(decide(kb, "이벤트", "전자금융입금 완료") == CashDecision.Ignore)
 for ((title, body, direction) in listOf(
   Triple("입금 5,000원", "타행이체입금 5,000원", "income"),
   Triple("출금 5,000원", "잔액 27,000원  모바일출금 5,000", "expense"),
   Triple("5,000원 입금", "보통예금", "income"),
   Triple("입금 5000원", "", "income"),
   Triple("KB스타뱅킹", "이체입금 5,000원 완료", "income"),
   Triple("KB스타뱅킹", "거래내역 · 타행입금 5,000 잔액 32,000원", "income"),
   Triple("KB국민은행", "거래 알림: 5,000원이 출금되었습니다.", "expense"),
   Triple("계좌 거래 알림", "타행입금 5,000원 완료", "income"),
   Triple("", "5,000원이 입금되었습니다.", "income"),
   Triple("입금 알림", "타행입금 5,000원 완료", "income"),
   Triple("전자금융입금 5,000원", "잔액 18,200원", "income")
 )) {
   val record = (decide(kb,title,body) as? CashDecision.Record)?.preview
   check(record != null && record.amount == 5000L && record.direction == direction) { "Confirmed KB cash movement discarded: $title" }
   val wire = CaptureEvent.from(kb, record).wire()
   check(wire["counterpartyName"] == null && wire["accountSuffix"] == null && wire["localTime"] == "")
 }
 for (body in listOf("잔액 5,000원 출금 5,000원", "전자금융입금 4,000 잔액 5,000",
   "6,000원 입금", "출금이 완료되었습니다", "입금 5,000.50원",
   "입금 예정", "출금 요청", "입금 실패", "카드 승인", "미입금 안내", "처리되지 않았습니다",
   "입금 5,000원 입금 5,000원")) {
   check(decide(kb,"입금 5,000원",body) !is CashDecision.Record) { "Ambiguous KB movement recorded: $body" }
 }
 for (title in listOf("입금 예정 5,000원","카드 승인 5,000원","입금 0원","입금 50,00원"))
   check(decide(kb,title,"입금 5,000원") !is CashDecision.Record)
 check(decide(kb,"출금 안내","타행입금 5,000원 완료") !is CashDecision.Record)
 for (text in listOf("잔액 5,000원", "입금하면 5,000원", "혜택입금 5,000원", "지난 거래 예시: 5,000원이 출금되었습니다.",
     "출금 전 잔액 5,000원", "5,000원이 출금되지 않았습니다.", "출금 5,000원 완료 시 혜택 제공",
     "입금 5만원 잔액 99,000원", "출금 5 USD 잔액 9,000원", "출금 5-10원 잔액 10,000원"))
   check(decide(kb,"KB스타뱅킹",text) !is CashDecision.Record)
 check(decide("com.kakao.talk","입금 5,000원","타행이체입금 5,000원") == CashDecision.Ignore)
 check(decide("com.kakaobank.channel","입금 5,000원","타행이체입금 5,000원") !is CashDecision.Record)
 val partial = (decide(kb,"입금 5,000원","11/20 12:10 123456-**-***789\n타행이체입금 5,000원") as CashDecision.Record).preview
 check(partial.localTime == "11/20 12:10" && CaptureEvent.from(kb,partial).accountSuffix == "789" && partial.counterparty == null)
 check((decide(kb,"입금 5,000원","최근 접속 11/20 12:10") as CashDecision.Record).preview.localTime == "")
 check((decide(kb,"입금 5,000원","거래시각: 11/20 12:10") as CashDecision.Record).preview.localTime == "11/20 12:10")
 val head = "예*시님 11/20 12:10 123456-**-***789 "
 for (prefix in listOf("", head)) {
   for (separator in listOf(" ", "\n", "\r\n")) {
     for ((method, title, direction) in listOf(
       Triple("오픈뱅킹출금", "출금 4,900원", "expense"),
       Triple("체크카드출금", "출금 4,900원", "expense"),
       Triple("전자금융입금", "입금 4,900원", "income")
     )) {
       for (name in listOf("모의상점", "오픈뱅킹 연구소", "모의상점 오픈뱅킹")) {
         val preview = (decide(kb,title,prefix+name+separator+method+" 4,900원 잔액 93,000원") as CashDecision.Record).preview
         val event = CaptureEvent.from(kb,preview)
         check(event.counterpartyName == name) { "KB counterparty boundary: expected '$name', got '${event.counterpartyName}' ($method)" }
         check(event.direction == direction && event.amount == 4900L)
         check(event.accountSuffix == (if (prefix.isEmpty()) null else "789"))
       }
     }
   }
 }
 val inline = (decide(kb,"출금 4,900원",head+"모의상점 오픈뱅킹출금 4,900 잔액 93,000") as CashDecision.Record).preview
 check(inline.counterparty == "모의상점" && inline.amount == 4900L && inline.localTime == "11/20 12:10")
 for (row in listOf("오픈뱅킹출금", "모의상점 미지원출금", "가상님 오픈뱅킹출금", "12345678901234 오픈뱅킹출금")) {
   val preview = (decide(kb,"출금 4,900원","$row 4,900원 잔액 93,000원") as? CashDecision.Record)?.preview
   check(preview != null && preview.amount == 4900L && preview.counterparty == null) { "Ambiguous party should stay unknown: $row" }
 }
 for (title in listOf("입금 4,900원", "출금 93,000원"))
   check(decide(kb,title,"모의상점 오픈뱅킹출금 4,900원 잔액 93,000원") !is CashDecision.Record)
 checkKbCounterpartyTransferBoundary()
 checkKbPrivateCounterpartyFields()
 checkKbAutomaticTransferParty()
 check((decide(kb,"입금 5,000원",head+"가상 상대\n타행환입금 5,000 잔액 7,500") as CashDecision.Record).preview.counterparty == "가상 상대")
 check((decide(kb,"입금 5,000원",head+"12345678901234\n타행환입금 5,000 잔액 7,500") as CashDecision.Record).preview.counterparty == null)
 val tossApp = "viva.republica.toss"
 val kakaoApp = "com.kakaobank.channel"
 val body = "예시상대 → 내 토스뱅크 통장"
 check(decide(tossApp, "10,000원 입금", body) is CashDecision.Record)
 check(decide(kakaoApp, "출금 1,000원", "입출금통장(1234) → 예시상대") is CashDecision.Record)
 check(decide(kakaoApp, "입금 1,000원", "입출금통장(1234) → 예시상대") == CashDecision.ReviewFormat)
 check(decide(tossApp, "10,000원 입금", "다른 계좌 표시") == CashDecision.ReviewFormat)
 val forwarded = decide(tossApp, "19,800원 결제", "KB국민체크 | 가상 상점(일시불)") as CashDecision.Record
 check(forwarded.preview.counterparty == "가상 상점")
 check(CaptureEvent.from(tossApp, forwarded.preview).wire()["paymentInstrument"] == "kb-check-card")
 check(decide(kakaoApp, "19,800원 결제", "KB국민체크 | 가상 상점(일시불)") == CashDecision.Ignore)
 check(decide("com.android.shell", "19,800원 결제", "KB국민체크 | 가상 상점(일시불)") == CashDecision.Ignore)
 val noKbBodyEvidence = decide(kb, "체크카드출금 19,800원", "가상 상점") as CashDecision.Record
 check("paymentInstrument" !in CaptureEvent.from(kb, noKbBodyEvidence.preview).wire())
 for (invalid in listOf("KB국민체크 | 010-1111-2222", "KB국민체크 | 결제 취소", "토스체크 | 가상 상점",
   "자세히 확인", "19,800원 결제", "비공개 계좌", "가상상점\n부가정보")) {
   check(decide(tossApp, "19,800원 결제", invalid) !is CashDecision.Record)
 }
 for (sensitive in listOf("인증 번호 123456", "인 증 코 드 123456", "비밀번호 1234",
   "비 밀 번 호 1234", "카드 PIN 1234", "승 인 번 호 12345678", "123456",
   "인증 123456", "코드 1234 인증", "핀번호 1234")) {
   val forms = listOf("19,800원 결제" to sensitive,
     "19,800원 결제" to "KB국민체크 | $sensitive",
     "19,800원 출금" to "내 토스뱅크 → $sensitive")
   check(forms.none { (title, body) -> decide(tossApp, title, body) is CashDecision.Record }) {
     "A sensitive label or standalone code must not produce a transportable Toss event"
   }
 }
 val numberedMerchant = decide(tossApp, "19,800원 결제", "가상상점 1234") as CashDecision.Record
 check(numberedMerchant.preview.counterparty == "가상상점 1234")
 for (app in listOf("com.kakao.talk", "com.google.android.apps.messaging"))
   check(decide(app, "10,000원 입금", body) == CashDecision.Ignore)
 for (text in listOf("입금 예정", "인증코드", "승인 안내", "", "x".repeat(2049)))
   check(decide(tossApp, "10,000원 입금", text) == CashDecision.Ignore)
 println("PASS: KB/Kakao/Toss and strict synthetic financial message formats")
}

/** A name supplements an independently confirmed KB debit; it cannot prove a transaction. */
private fun checkKbAutomaticTransferParty() {
 val kb = "com.kbstar.kbbank"
 val header = "모*형님 11/20 12:10 000000-**-***321"
 val debit = "자동이체출금 12,340"
 fun decide(body: String, title: String = "출금 12,340원") =
   NotificationSourceParser.decide(kb, title, body, 1793768400000L, allowPaymentDetails = false)
 fun event(body: String): CaptureEvent {
   val record = decide(body) as? CashDecision.Record ?: error("Missing confirmed KB debit")
   return CaptureEvent.from(kb, record.preview).also {
     check(it.direction == "expense" && it.amount == 12340L && it.parserVersion == "kb-v1")
     check(it.paymentInstrument == null)
   }
 }
 for (body in listOf(
   "$header 가상통신\n$debit",
   "$header 가상통신\r\n${debit}원\r\n잔액 12,340원",
   "$header 가상통신\n오픈뱅킹출금 12,340"
 )) {
   val row = event(body)
   check(row.counterpartyName == "가상통신") { "KB debit lost the verified member-row counterparty" }
   val sent = captureSyntheticPost(row)
   check(sent.getString("counterpartyName") == "가상통신" && sent.getLong("amountKrw") == 12340L)
   check(sent.getString("accountSuffix") == "321" && !sent.toString().contains("모*형"))
 }
 for (body in listOf(
   "$header 가상통신\n미등록출금 12,340", "$header 가상통신\n$debit\n추가 안내",
   "$header 가상통신\n가상전력\n$debit", "$header 자동이체\n$debit", "$header 상대 미표시\n$debit",
   "$header 가상연락처 010-0000-0000\n$debit", "$header 보 안 코 드\n$debit", "$header 비 번 1234\n$debit",
   "$header pass code 1234\n$debit", "$header pass word 1234\n$debit",
   "가상통신\n$debit", "모*형님 11/20 12:10 000000-00-000321 가상통신\n$debit"
 )) check(event(body).counterpartyName == null) { "Unverified or sensitive KB counterparty" }
 for (body in listOf("$header 가상통신\n자동이체출금 12,341", "$header 가상통신\n$debit 예정", "$header 가상통신\n$debit 취소"))
   check(decide(body) !is CashDecision.Record)
 check(decide("$header 가상통신\n$debit", "입금 12,340원") !is CashDecision.Record)
}

private fun checkKbPrivateCounterpartyFields() {
 val kb = "com.kbstar.kbbank"
 val title = "출금 4,900원"
 val header = "모*형님 11/20 12:10 000000-**-***321"
 val failures = mutableListOf<String>()
 for ((id, field, expected) in listOf(
   Triple("owner-label", "예금주 모의이름", null),
   Triple("owner-name-label", "예금주명 모의이름", null),
   Triple("owner-info-label", "예금주정보 모의이름", null),
   Triple("owner-with-particle", "예금주는 모의이름", null),
   Triple("owner-name-with-particle", "예금주명은 모의이름", null),
   Triple("email", "fixture@example.invalid", null),
   Triple("merchant-with-owner-substring", "가상예금주식당", "가상예금주식당"),
   Triple("merchant", "모의·책&차", "모의·책&차")
 )) {
   val legacy = "$header $field\n오픈뱅킹출금 4,900 잔액91,000"
   val flat = "$field 오픈뱅킹출금 4,900원 잔액 91,000원"
   for ((layout, preview) in listOf(
     "legacy" to FinancialNotificationParser.parse(title, legacy, 1000L),
     "kb-legacy" to (NotificationSourceParser.decide(kb, title, legacy, 1000L) as? CashDecision.Record)?.preview,
     "flat" to (NotificationSourceParser.decide(kb, title, flat, 1000L) as? CashDecision.Record)?.preview
   )) {
     if (preview == null || preview.amount != 4900L || preview.direction != "expense" ||
         preview.wire()["counterparty"] != expected ||
         CaptureEvent.from(kb, preview).wire()["counterpartyName"] != expected) failures.add("$layout/$id")
   }
 }
 check(failures.isEmpty()) { "KB counterparty privacy: ${failures.joinToString()}" }
}

/** Every example proves one synthetic debit; naming uncertainty must not drop the transaction. */
private fun checkKbCounterpartyTransferBoundary() {
 val kb = "com.kbstar.kbbank"
 val header = "모*형님 11/20 12:10 000000-**-***321"
 val method = "오픈뱅킹출금 4,900원"
 fun checkWire(id: String, body: String, withHeader: Boolean, party: String?, title: String = "출금 4,900원") {
   val decision = NotificationSourceParser.decide(kb, title, body, 1000L)
   val preview = (decision as? CashDecision.Record)?.preview ?: error("$id: confirmed debit was discarded")
   val wire = CaptureEvent.from(kb, preview).wire()
   check(wire["direction"] == "expense" && wire["amount"] == 4900L) { "$id: wrong transaction" }
   check(wire["counterpartyName"] == party) { "$id: incorrect counterparty transfer" }
   check(wire["accountSuffix"] == (if (withHeader) "321" else null) &&
     wire["localTime"] == (if (withHeader) "11/20 12:10" else "")) { "$id: wrong account or time metadata" }
 }
 for ((id, tail) in listOf(
   "repeated-masked-owner" to "모*형님\n$method",
   "short-account-digits" to "0321",
   "amount-is-not-a-party" to "4900원",
   "labeled-account-digits" to "계좌 끝자리 0321",
   "balance-only" to "잔액 91,000원",
   "bare-method" to "오픈뱅킹",
   "method-amount-only" to method,
   "memo-not-a-payee" to "적요: 모의회비",
   "two-unlabeled-parties" to "가상상점\n가상상회\n$method",
   "party-and-free-text" to "가상상점\n적요: 모의회비"
 )) checkWire(id, "$header\n$tail", true, null)
 // The older inline layout is still reachable before the split-line name extractor.
 checkWire("inline-memo", "$header 적요: 모의회비\n오픈뱅킹출금 4,900 잔액91,000", true, null)
 checkWire("compact-unknown-method", "가상상점 간편정산출금 4,900원", false, null)
 checkWire("split-name-no-method", "$header\r\n가상별빛 서점\r\n잔액 91,000원", true, "가상별빛 서점")
 checkWire("existing-inline-merchant-punctuation", "$header 모의·책&차\n잔액 91,000원", true, "모의·책&차")
 checkWire("compact-name-ending-in-method-word", "가상 오픈뱅킹 $method", false, "가상 오픈뱅킹")
 checkWire("generic-title-trusted-header", "$header 가상서점\n$method", true, "가상서점", "KB스타뱅킹")
 checkWire("generic-title-no-header", "가상서점\n$method", false, null, "KB스타뱅킹")
}
