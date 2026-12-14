# Notification delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax for tracking.

**Goal:** 합성 알림별 고유 ID와 세션에 결속된 제한적 메모리 전달 구조를 만든다.

**Architecture:** Kotlin이 판독 직후 UUID v4를 한 번 부여하고 개별 이벤트를 보관한다. JS는 현재 실행·계정 경계를 통과한 읽기/확인만 제공하며, 마지막 화면 미리보기와 전달 이벤트를 분리한다. 네트워크 전송은 추가하지 않는다.

**Tech Stack:** 기존 Kotlin/JVM, Expo bridge, TypeScript, Zod, Vitest. 새 의존성 없음.

**Spec:** `docs/status/2026-11-02-notification-test-hardening.ko.md` 5장 1단계 및 사용자의 이번 진행 요청.

## Global Constraints

- 실제 서버 접수 기본 비활성 유지. Supabase migration, BFF/API, 화면 변경 없음.
- 전달함은 `com.android.shell` 합성 출처만 사용. 실제 KB 미리보기의 허용 범위를 넓히지 않는다.
- 최대 32건, 메모리만 사용. 원문·OS 알림 키·계좌 단서·사용자 ID를 이벤트에 싣지 않는다.
- 이벤트에는 UUID v4, 실제 출처, parserVersion, 입출금 방향/금액/상대명, 수신 시각, 판독된 지역 시각과 timeNeedsReview만 둔다. 지역 시각을 임의 UTC로 변환하지 않는다.
- 읽기는 항목을 지우지 않고, 명시적 확인은 현재 세대의 정확한 eventId만 지운다. 확인은 서버 저장 성공의 증거가 아니다.
- 중지·전면 이탈·연결 해제·용량 초과 시 전달함을 비운다. 5초 허용이 만료되면 다음 네이티브 접근에서 자료 반환 전에 비운다. 만료 시각에 물리적 메모리를 즉시 덮어쓰는 타이머는 없으며, 무제한 재시도·영속 보관도 없다.
- JS 전달 핸들은 생성 당시 run과 AccessScope를 캡처하고 비동기 호출 전후 검사한다. 이전 핸들을 다음 로그인에 재사용할 수 없다.
- 기존 source key+postedAt 중복 경계는 유지한다. UUID는 은행+토스 교차 앱 중복 병합을 해결하지 않는다.

## Approaches

1. 마지막 미리보기 재사용: 연속 알림 누락으로 제외.
2. 제한적 메모리 전달함: 승인된 후속 방향과 일치하여 채택. 화면 밖/중지 시 복구하지 않고 수기로 보완하는 기존 정책 유지.
3. 영속 전송 대기열: 현재 사용자 정책·범위를 넘어 제외.

## Review Focus

1. 같은 알림 재수신/재조회에도 ID가 바뀌거나 두 번 쌓이지 않는가.
2. 오래된 세대의 읽기/확인이 새 세대의 이벤트에 영향을 주는가.
3. 권한 만료/동의 철회/계정 변경 중 늦은 bridge 응답이 자료를 노출하는가.
4. 원문·마스킹 계좌·합성 출처가 금융기관 출처로 잘못 전달되는가.
5. 과량 알림이나 잘못된 bridge 응답을 성공으로 취급하는가.

## Files and scope

- Kotlin: `CaptureEngine.kt`, 신규 `CaptureEvent.kt`, `NotificationAccessModule.kt`.
- 네이티브 시험: `CaptureBehaviorTest.kt`, 신규 `CaptureDeliveryTest.kt`, `tooling/test-notification-native.ps1`.
- TS: `collector/android-capture.ts`, 신규 `collector/notification-delivery.ts`, `collector/collection-runtime.ts`.
- TS 시험: `android-capture.test.ts`, 신규 `notification-delivery.test.ts`, `collection-runtime.test.ts`.
- 문서: 이 계획, `docs/status/2026-11-02-notification-delivery.ko.md`.
- 실제 예상: 구현/시험 12파일 + 문서2파일, 약350~550줄. 기존6~8파일 추정에서 네이티브 시험 분리와 세션 경계 검증 때문에 증가. 신규 UI/API 프로젝트가 아니다.

### Task 1: Native event handoff

**Interfaces:** `CaptureEngine.pendingEvents(expected: Int): List<CaptureEvent>`; `acknowledge(expected: Int, eventId: String): Boolean`. bridge는 `pendingCaptureEvents(epoch)`와 `acknowledgeCaptureEvent(epoch, eventId)`.

- [x] `CaptureDeliveryTest.kt`에서 고유 UUID/중복/연속32건/확인 후 제거/33건 초과 중지/모든 중지 경계/합성 출처만/불필요 필드 없음 시험 작성.
- [x] 기존 Kotlin 실행 도구에 해당 시험 소스를 추가하고 실행하여 미구현 실패 확인.
- [x] 최소 구현. `UUID.randomUUID()`와 기존 동기화 경계를 사용하고 stop에서 전달함도 초기화.
- [x] Kotlin 전체 동작 시험 실행. PASS.

### Task 2: Session-bound JS handoff

**Consumes:** Task1 bridge. **Produces:** strict event schema, `NotificationDelivery.read()` / `acknowledge(eventId)`, `CollectionRuntime.delivery()`의 현재 실행 전용 핸들.

- [x] Vitest에서 잘못된 UUID/필드/과량/중복ID 거절, 전후 세션 검사, 늦은 결과 폐기, 구 APK 거절, stop 후 핸들 폐기 시험 작성.
- [x] 집중 시험 실행하여 실패 확인.
- [x] TS bridge와 전달 핸들 구현. 기존 네이티브 미리보기는 유지하며 새 네트워크 요청·자동 소비자는 연결하지 않는다.
- [x] 집중 시험, mobile typecheck, 전체 repository test, lint 실행. 모두 PASS.
- [x] 검증된 이번 변경만 `dad6346`으로 로컬 커밋하여 QA 기준점 생성. 사용자 요청의 원격 푸시는 기존3커밋이며 신규 구현은 별도 로컬 상태로 보고.

### Task 3: QA, review, CSO and handoff

- [x] QA: 합성 기능 경계·최종 회귀 검사, 새 근거 보고서 저장. 4개 최종 probe 통과.
- [x] review: 신규 diff와 인접 세션/권한 로직 독립 리뷰. PR22 전체 재검토로 과장하지 않음. 수정 필요 결함 없음, 지연 메모리 정리 한계 기록.
- [x] CSO: 격리 정적 검사 수행. run `1793590518660-30eaf3b66336a4c7`, finished/partial. Windows 자동 스캐너 미수행.
- [x] 결과 MD에 CI SHA, 수행/미수행 검증, 후속 BFF·서버 연결 조건 기록. Notion에도 같은 최종 요약 기록.

## Execution notes

- 이전3커밋 `c1dbdfe`, `7568728`, `8c15afe` 정상 push 완료. 해당 SHA의 push/PR CI 성공 확인 후 제품 코드를 변경했다.
- 사용자 기존 지시대로 반복 승인 없이 진행. 보안·외부 범위 확대가 필요한 경우에만 별도 확인.
