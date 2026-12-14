# Android 카드 결제일 리마인더 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 합성 카드 청구를 실제 출금과 구분하고, 사용자가 선택한 대표 Android 기기에서 결제일에 금액 노출 없이 한 번 상기시킨다.

**Architecture:** 게시된 알림을 이미 검증하는 Android 경계 안에 거래와 독립된 청구 판독 분기를 둔다. 기기에는 최소 청구 정보만 암호화해 저장하고 OS 예약에는 불투명 키만 넘긴다. 발송과 상세 열기는 동일 계정·대표 기기·동의를 서버에서 다시 확인하며, 장부 접수 API를 호출하지 않는다.

**Tech Stack:** 기존 Expo 57 / React Native 0.86, Kotlin Android 모듈, Expo SecureStore의 기존 세션, 네이티브 Kotlin 시험 도구와 Vitest. 서버에 청구 저장소나 푸시 서비스를 만들지 않는다.

**Spec:** [승인된 설계서](../specs/2026-11-23-card-payment-reminders-design.md)

## Global Constraints

- 기본 꺼짐. 거주지 시간대 09:00, 사용자가 시·분 변경 가능. 연도 없는 예정일은 수신 당일~45일(양끝 포함), 단일 유효 날짜만. 거래 시각 판독 정책은 그대로 둔다.
- 날짜·양의 원화 금액이 각각 하나로 확정된 청구만. 같은 계정·결제일의 안내는 한 번. 청구를 생성·정정·취소해도 장부·통계·환불·확인 필요 건수는 그대로다.
- 표시 문구는 **‘오늘 결제 예정인 카드가 있어요’**. 금액·발급사는 인증 후 상세에서만. 원문·식별번호·포인트·잔액·토큰을 예약, 로그, 백업, 화면 이동 인수에 남기지 않는다.
- 첫 APK는 태그가 검증된 합성 출처만. 실문자·채팅 이력 조회, 운영 출처 확장, 새 장기 자격증명, 정각 알람 특별 권한, 원격 푸시는 범위 밖이다.
- 작업 단위는 아래 순서로 구현하되 사용자의 요청대로 테스트 작성·실행은 기능 묶음 끝에 모은다. 단, 기술적으로 성립하는지 확인하는 2번 관문은 뒤로 미루지 않는다. 로컬 커밋만, 무관한 기존 변경은 포함하지 않는다.

## Review Focus

1. 사용자가 앱을 며칠 열지 않아 단기 인증이 만료돼도, 유효한 기존 로그인으로 다시 확인 가능해야 한다. 앱 복귀 시에만 성공하면 미통과(작업 2·5).
2. 발송 직후 다른 폰이 대표가 되거나 다른 계정으로 바뀌면 예전 알림을 눌러도 금액을 볼 수 없어야 한다(작업 2·4).
3. 포인트·기준일·주의사항 속 ‘출금/취소’가 섞여도 실제 거래나 잘못된 예약을 만들지 않아야 한다(작업 1).
4. 같은 날 여러 카드의 청구, 정정, 재부팅이 겹쳐도 시스템 안내는 하나이며 서로 다른 청구액을 합치지 않아야 한다(작업 3).
5. 연말·DST·여행·당일 지연에서 거주지 기준 결제일이 바뀌거나 지난 청구가 다음 날 울려서는 안 된다(작업 1·3).

---

## 파일 지도 및 시작 상태

아래 경로의 `M`은 `apps/mobile`, `A`는 `apps/mobile/modules/notification-access/android`, `K`는 `A/src/main/java/com/accountbook/notificationaccess`, `KT`는 `A/src/test/kotlin`이다. 파일명 앞의 **+** 는 새 파일이다.

| 작업 | 파일과 책임 |
| --- | --- |
| 1. 판독 | +`K/CardBillParser.kt`, +`KT/CardBillParserTest.kt`; 기존 `K/NotificationSourceParser.kt`·`K/BackgroundNotificationEngine.kt`의 출처/판독 분기, `KT/CaptureBehaviorTest.kt`·`M/tooling/test-notification-native.ps1`의 시험 등록 |
| 2. 실행 시 인증 | `M/src/app-runtime.ts`, `M/app/index.tsx`, +`M/src/reminders/reminder-authority.ts` 및 동명 `.test.ts`; +`M/index.js`·`M/package.json`(라우터와 백그라운드 작업 진입점), +`K/ReminderJobService.kt`·`A/src/main/AndroidManifest.xml`·`K/NotificationAccessModule.kt`(앱 UI 없는 작업 시작과 결과 반환) |
| 3. 예약·저장 | +`K/CardBillStore.kt`, +`K/ReminderSchedule.kt`, +`K/ReminderReceiver.kt`, +`KT/ReminderScheduleTest.kt`; `K/BackgroundNotificationRuntime.kt`·`K/BackgroundNotificationEngine.kt`·`K/NotificationAccessModule.kt` 및 manifest |
| 4. 설정과 상세 | +`M/src/reminders/reminder-controller.ts` 및 동명 `.test.ts`, +`M/src/ui/card-bill-reminders.tsx`; `M/src/platform/notification-access.ts`, `M/src/ui/collector-screen.tsx`, `M/src/ui/ledger-flow.tsx`, `M/app/index.tsx`, `M/src/collector/capture-disclosure.ts`, `M/src/auth/session-manager.ts`(로그아웃·동의 철회·대표 기기 해제 정리) |
| 5. 증거 | `M/tooling/post-synthetic-notification.ps1`(고정 가상 사례), `M/tooling/build-android-synthetic.ps1`(합성 APK와 JS 번들 검증), +`docs/status/2026-11-23-card-payment-reminders-validation.ko.md`(실제로 수행한 것만 기록) |

현재 `FinancialMessageParser.kt` 등 기존 NH/MG 변경은 작업 트리에 있고 일부는 아직 Git 미추적이다. 합성 APK 도구는 명시적으로 추적된 입력만 복사한다. 빌드 전에 그 묶음을 따로 검토해 기준 커밋으로 보존하거나 기존 작업자의 기준 커밋을 사용한다. 리마인더 커밋에 기존 변경을 통째로 넣거나 빌드 안전 검사를 우회하지 않는다.

### 작업 1. 거래와 무관한 청구 판독

**계약:** `CardBillParser.parse(title: String, body: String, receivedAtMs: Long, zoneId: String): BillNotice?`. `BillNotice`는 발급사·예정일(ISO 날짜)·원화 금액(Long)으로 구성한다. 첫 NH 형식에 없는 청구 ID·카드번호는 만들지 않는다.

- [ ] 합성 전용 백그라운드 모드, 기존 OS 출처·태그 검사, 서버 권한 검사, 로컬 리마인더 활성 여부를 통과한 곳에서만 청구 판독을 시도한다. 금액 라벨과 청구일 라벨에 각각 묶인 값을 읽는다. 청구가 맞으면 현금 경로로 내려보내지 않는다. 기존 `CashDecision`의 ‘예정’ 차단을 약화시키지 않는다. 거주지 미설정 시 예약하지 않는다.
- [ ] API 24에서도 동작하는 엄격한 달력 해석을 사용한다. 숫자 오버플로, 0원, 존재하지 않는 날짜, 잘린 제목/본문, 여러 결제금액을 거절한다. 광고·인증·승인문은 제외하되 정상 청구의 고정 유의사항만으로 청구를 거절하지 않는다.
- [ ] 묶음 시험에 넣을 단언: `check(parsed.amountKrw == 24_000L && parsed.dueDate == "2027-01-12")` (수신 2026-12-30, 포인트 600·다른 기준일); `check(cashPosts == 0 && reviewCount == 0)`; D+45 수락/D+46 제외, 잘못된 발신·두 금액·카드 이용취소는 예약 0. 기존 네 NH/MG 형식은 기존 결과 그대로. 로컬 커밋 단위: `feat(mobile): distinguish synthetic card bills from cash events`.

### 작업 2. 먼저 확인할 관문: 앱이 닫혀 있어도 기존 로그인으로 인증할 수 있는가

**계약:** `verifyReminderAuthority(expected: ReminderScope): Promise<"allowed" | "revoked" | "unavailable">`. `ReminderScope`는 계정·설치 ID와 기존 대표/동의 버전이며 토큰은 포함하지 않는다. `allowed`는 현재 로그인과 설치 일치, `active_here`, 같은 버전의 현행 동의 모두가 맞을 때뿐이다.

**승인된 변경(11/23):** 아래 최초안에서 일반 로그인 복원·토큰 갱신을 이용하는 부분은 전용 읽기 조회로 대체한다. 갱신/판독 시작은 **각각 0회**가 합격 기준이다. 서버는 발송·상세용 허용 여부만 반환하고, 기존 거래·수집 경로의 인증 요구는 바꾸지 않는다. 실기기 콜드 스타트 합격 기준은 그대로다.

- [ ] 기존 `createRuntime()`이 같은 JS 런타임에서 공유되도록 한다. 예약용 작업과 화면이 다른 `SessionManager`로 같은 토큰을 동시에 회전시키지 않도록 최초 복원 promise·직렬 갱신을 공유한다. `restore()/revalidate()`, `collectorState()`, `notificationConsent()` 경로를 사용하며 읽기 작업이 판독 시작이나 동의 변경을 호출하지 않는다. 일시적 실패와 명시적 철회를 구분한다.
- [ ] 앱용 비공개 Android 작업 서비스에서 JS 런타임을 깨우고 등록된 작업에 불투명 키만 넘기는 **합성 빌드 전용** 검증 경로를 만든다. 사용자 화면·별도 프로세스·항상 켜진 포그라운드 서비스는 열지 않는다. SecureStore 파일을 직접 해독하거나 토큰 사본을 네이티브 저장소에 만드는 방식은 금지한다. 개발용 Metro 연결이 살아 있는 경우만으로 합격시키지 않는다.
- [ ] 현재 빌드 스크립트는 `:app:assembleDebug` 산출물을 만든다. 개발 서버를 끊어도 앱 작업이 시작되는지 보려면 합성 전용 APK에 동일 소스의 JS 번들이 포함됐음을 확인한다. 없으면 합성 빌드 도구에서만 테스트용 번들을 패키징한다. 운영 release에서 합성 출처를 여는 방식은 쓰지 않는다.
- [ ] 기술 관문: 잠긴 시험 기기(재부팅 후 최초 잠금 해제를 한 상태), 앱 UI 없음, 프로세스 재생성·단기 인증 만료, 서버 접근 가능 상태에서 `allowed` 확인. 대표 기기가 교체됐으면 `revoked`, 오프라인이면 `unavailable`. 두 호출이 겹쳐도 `expect(refreshCalls).toBe(1)`, 모든 경우 `expect(captureStarts).toBe(0)`. **구조적으로 불가능하면 작업 3·4의 활성화는 보류하고 제약과 결과를 보고한다.** 서버 권한을 생략해 통과시키지 않는다. 커밋: `feat(mobile): verify reminder authority without reopening the app`.

### 작업 3. 암호화 저장, 날짜별 예약, 정정·취소

**계약:** `CardBillStore`는 scope별 `apply(eventKey, change)`, `due(day)`, `claimDay(day)`, `clear()`를 제공한다. `change`는 신규, 명시적 정정, 청구 전체 취소 중 하나다. `ReminderSchedule.nextAt(dueDate, hour, minute, zoneId, nowMs): Long?`는 미래 시각·당일 즉시 또는 만료(null)를 반환한다.

- [ ] Android Keystore 키로 암호화하고 앱의 백업 제외 저장소에 원자적으로 쓴다. 무결성 오류/키 교체 시 내용을 공개하지 않는다. 수신 이벤트를 재처리하지 않고, 정정·전체 취소는 발급사 내 안정적 청구 참조 또는 유일한 카드 단서+명시 청구 주기가 맞아야 한다. 단서 없는 신규는 따로 표시하며 합산 금지. 이미 알린 건의 날짜 정정도 재발송하지 않는다.
- [ ] 계정/거주지 달력 날짜당 비정각 예약 하나만 유지한다. 시각·거주지 변경 및 재부팅 후 미발송분만 다시 예약하고, 날짜가 지나면 데이터·표시 알림을 정리한다. 예약/재부팅 수신기는 판독을 켜지 않는다. 당일 인증·권한 확인 후 날짜 발송권을 원자적으로 확보하고 같은 알림 ID로 게시한다. 게시 직전 프로세스가 죽는 드문 경우에는 이중 알림보다 누락을 택한다. 네트워크 판정 불가를 ‘발송함’으로 처리하지 않는다.
- [ ] 실제 시각을 바꾸지 않는 주입 시계로 확인: `check(postCount == 1 && distinctBills == 2)` (두 카드·한 날짜·재부팅); `check(afterMidnightPostCount == 0)`; DST gap→다음 유효 시각, overlap→첫 시각; 이미 알린 청구가 이튿날로 정정돼도 추가 게시 0. 앱·개별 채널 차단도 확인하고, OS 예약에는 불투명 ID만 둔다. 커밋: `feat(android): schedule private daily bill reminders`.

### 작업 4. 선택형 설정과 인증 후 상세

**계약:** 모듈은 `getReminderSettings()`, `setReminderTime(hour, minute)`, `setRemindersEnabled(enabled)`, `clearReminders()` 및 인증 확인한 날짜 상세 조회를 제공한다. 예전 APK에서는 기능 미지원으로 처리한다.

- [ ] 대표 기기의 설정에 기본 꺼짐, 09:00, 장부의 거주지, 시각 변경, 로컬 보관 안내를 연결한다. Android 13+ 표시 권한은 켜기를 누를 때만 요청하고 은행 알림 접근 권한과 구분한다. 켜기만으로 수집 시작·대표 지정·기존 서버 동의가 바뀌지 않아야 한다. 거주지나 표시 권한이 없으면 필요한 설정을 안내한다.
- [ ] 결제일 알림 탭은 불투명 키를 전달한다. 사용자/설치·대표·동의 재검사 및 미만료 확인 **후에만** 발급사·예정일·최신 금액을 반환한다. 차단/계정 전환 시 이미 열린 화면의 상세도 비운다. 잠금 알림·기록·인텐트에는 금액을 넣지 않는다. 판독 중지는 기존 예약 유지, 로그아웃/철회/대표 해제/기능 끄기는 예약·키 범위 데이터·표시 안내를 제거한다.
- [ ] `expect(offline.details).toBeNull()`, `expect(afterAccountSwitch.details).toBeNull()`, `expect(denied.effectiveEnabled).toBe(false)`, `expect(stopOnly.pending).toBe(1)`. 거주지를 바꿔도 이미 게시한 건은 다시 울리지 않는다. 커밋: `feat(mobile): add opt-in bill reminder settings and private detail`.

### 작업 5. 묶음 검증과 실기기 인수

- [ ] 문법·회귀: 위 사례를 각각 매핑된 Kotlin/TS 시험에 작성한다. 저장소 루트에서 `pnpm --filter @account-book/mobile typecheck`, `pnpm --filter @account-book/mobile test`, `./apps/mobile/tooling/test-notification-native.ps1 -JavaHome $JavaHome -GradleCache $GradleCache` 실행. 세 명령 종료 코드 0 + 기존 네이티브 시험 진입점에서 새 시험도 호출됨을 확인한다. 기존 판독·거래가 깨지면 실기기에 올리지 않는다.
- [ ] `./apps/mobile/tooling/build-android-synthetic.ps1 -SnapshotRoot $SnapshotRoot -ToolsRoot $ToolsRoot -NodeDirectory $NodeDirectory -BackgroundCapture`로 짧은 경로의 검증용 APK를 빌드한다. 경로 변수는 기존 [실기기 시험 가이드](../../guides/android-device-testing.ko.md)와 로컬 빌드 환경에서 확인한다. 추적 소스 일치, 합성 모드 켜짐·실제 모드 꺼짐, 설치 APK 일치를 확인한다. 권한은 사용자가 합성 시험 단계에서만 직접 선택한다.
- [ ] `post-synthetic-notification.ps1`의 닫힌 사례 목록에 `card-bill`, NH/MG 입출금 4개를 추가한다. 가짜 청구 → 장부 변화 0 → 당일 알림 1 → 인증된 상세의 가상 금액을 확인한다. NH/MG는 판독→저장→장부 4건, 같은 이벤트 재전달로 합계 증가 0을 확인한다(기존 스크립트처럼 매번 새 태그를 쓰는 호출은 같은 이벤트의 재전달이 아니다). 거래를 요약한 수치만 기록한다.
- [ ] 프로세스 종료/잠금·재부팅 후 경로, 인증 갱신 경과, 계정 전환·원격 철회, 권한 거부를 구분해 기록한다. 장기간 예약은 시험 시계의 경과와 실제 날짜를 넘긴 관찰을 분리해 기록하고, 짧은 알림 한 건만으로 완료 표시하지 않는다. 종단간 증거가 없으면 ‘미검증’으로 남긴다. 시험용 예약·동의·대표 지정 정리 뒤 사용자가 올린 권한만 복원한다. 결과 커밋: `test(mobile): verify synthetic payment reminders and cash receipts`. 푸시하지 않는다.
