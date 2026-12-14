# 알림 거래 시각 판독·확인 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** 명확한 알림 거래 시각을 저장하고, 추정 시각은 PC·모바일에서 기존 거래를 정정한다.
**Architecture:** 기존 시간 snapshot과 PATCH/version 계약을 재사용한다. Android는 최소 시각 문자열만 전달하고 모바일이 명시적 파서 시간대로 변환한다. 연도 없는 문자열은 추정 확정하지 않는다.
**Tech Stack:** Kotlin, TypeScript, React Native, Next.js, 기존 Temporal polyfill, Vitest, 로컬 PostgreSQL, Playwright.
**Spec:** 아래 승인 범위와 직전 사용자 승인(거래 시각 판독·확인 필요 처리). 반복 승인 없이 진행하라는 기존 요청에 따라 직접 실행한다.

## 승인 범위 / 설계

- 수신 시각을 거래 시각으로 확정하지 않는다. 연도·날짜·24시간 시각이 있고 유효한 경우만 자동 확정한다. 미래 시각은 수신 시각이 속한 분보다 뒤이면 보류한다.
- 기존 KB 합성 형식에 선택적 `YYYY/MM/DD HH:mm`을 시험용으로 추가한다. `MM/DD HH:mm`은 계속 확인 필요다. 실제 은행이 연도 포함 형식을 제공한다고 주장하지 않는다.
- 합성 KB 형식의 출처 시간대는 Asia/Seoul이다. 휴대폰·거주 시간대를 출처 시간대로 대체하지 않는다. 다른 금융 형식/오전·오후 판독은 미지원이며 임의 추측하지 않는다.
- 시간 누락/잘못된 날짜라도 검증된 금액·방향은 수신 시각 추정으로 유지한다. 시간대 이력 모호성의 기존 서버 409는 그대로 유지한다.
- 확인 필요 표시는 거래 snapshot의 `source=device_received`를 기준으로 한다. 접수 영수증의 `timeNeedsReview`는 최초 접수 결과이므로 사용자 수정으로 바꾸지 않는다.
- 사용자는 날짜만 확정하거나 날짜·분 단위 시각·명시적 시간대를 정정한다. DST 중복/없는 시각은 자동 보정하지 않고 다른 정확한 시간대/시각 입력을 요구한다. 서버의 당시 거주 기준 검증이 최종 권위다.
- 새 거래 생성/알림 재전송 없이 PATCH+expectedVersion 사용. 계좌·카테고리 미지정과 시각 확인 필요는 독립이다.
- 기존 설계의 수신 시각 추정 유지와 명시적 확인 방식을 채택. 현재 연도 자동 주입은 연말·지연 알림 오기록 때문에 제외. 모든 거래 수동 입력은 명확한 거래까지 불필요하게 막으므로 제외.

## Global Constraints

- 실제 금융 알림 저장/운영 DB/권한 변경/백그라운드 수집은 범위 밖. 합성 전용 제한 유지.
- 원문·계좌 단서를 서버로 추가 전송하지 않음. DB migration 없음.
- 기존 작업의 미커밋 문서 두 파일 보존. 원격 푸시 없음.
- PC는 Playwright로 확인. 실기기 검증은 별도 연결·사용자 권한 허용이 있어야 완료 표시.

## Review Focus

1. 연말·윤일·날짜 누락에서 연도 추측 금지.
2. 늦은 도착과 미래 시각의 구분, 분 정밀도 보존.
3. DST 중복·gap과 거주/출처 시간대 구분.
4. 수정 실패/경쟁 수정/계정 변경 시 초안과 다른 계정 데이터 격리.
5. 접수 결과 확인은 최초 영수증 기준, 이후 사용자 수정은 같은 거래 ID 유지.

## Task 1: 판독 시각 전달

**Files:** Android `CashNotificationParser.kt` 및 Kotlin 시험; 모바일 `notification-delivery.ts`, `notification-uploader.ts`, 신규 `notification-clock.ts` 및 시험.
**Interfaces:** `notificationClock(localTime, receivedAt)` → optional ManualLedgerTimeInput; 불확실하면 undefined. 명시적 YYYY/MM/DD만 Asia/Seoul 분 단위로 변환.
- [x] 연도·날짜 누락/잘못된 날짜·전날/연말·미래 테스트를 쓰고 실패 확인.
- [x] 최소 판독/전송 구현. 영수증의 확인 필요 여부가 요청 시각 존재 여부와 일치하는지 검증.
- [x] Kotlin 동작 시험과 모바일 Vitest 실행.

## Task 2: PC·모바일 기존 거래 시각 정정

**Files:** 공통 `local-clock.ts`·시험·package/index/lock; PC `transaction-time-editor.tsx`, `transaction-edit-form.tsx`, 관련 시험; 모바일 `native-ledger-client.ts`, `session-manager.ts`, `transaction-time-review.ts`, `transaction-time-review-screen.tsx`, `ledger-screen.tsx`, `ledger-presentation.ts`, 관련 시험.
**Interfaces:** `resolveLocalClock(date, clock, zone)` → ManualLedgerTimeInput 또는 RangeError; `buildTimeCorrection(row, draft)` → UpdateTransactionInput. 모바일 `updateTransaction(id,input)`은 기존 native PATCH 경로 사용.
- [x] 잘못된 날짜·DST·수정 payload·기존 필드 보존·동시 수정·추정 배지 시험 확인. 신규 동작은 RED→GREEN 검증.
- [x] 공통 변환과 두 UI를 연결. 입력 시간대 명시, 사용자 수정 후 source=user.
- [x] 관련 시험 및 변경 계층 전체 타입 검사.

## Task 3: 통합·리뷰·기록

**Files:** DB notification time 회귀 시험, 상태 문서, 본 계획.
- [x] 최초 추정 접수 → 같은 거래 PATCH → 조회 source=user·날짜 변경·행 수 불변 확인.
- [x] 계약/API/모바일/PC 회귀, typecheck, 소스 lint, 모바일 export·PC build 및 PC Playwright.
- [ ] 전체 루트 pnpm test 게이트: legacy 시간 제한 문제 때문에 전체 통과를 주장하지 않음.
- [x] qa·review와 독립 리뷰 실행. 모바일 로딩 중 정정 진입 문제를 재현·수정하고 재검토.
- [ ] cso 완료: SNAPSHOT_RACE로 현재 소스 스냅샷 생성 실패. 보안 통과가 아닌 미평가.
- [x] 개발 상태 문서에 구현/시험/미완료를 구분해 갱신.
- [ ] 새 모바일 UI 실기기 확인: APK 설치·사용자 권한 허용이 필요한 별도 단계.

## 실행 기록

- 시작 기준: HEAD 1f219eb, 기존 미커밋 문서 2개. 제품 코드 변경 없음.
- 구현 판단: 최초 영수증은 불변, 사용자 확인 상태는 거래 source로 판단한다. 영수증을 덮으면 동일 ID 접수 결과 확인이 바뀌므로 변경하지 않는다.
- 정정 계약 보완: 명시적 시각 PATCH는 occurredOn을 생략할 수 있다. 서버가 그 시각의 거주 이력으로 장부 날짜를 결정한다. 날짜를 함께 보냈다면 일치 검증은 유지하며, time=null 정정은 명시적 날짜가 필요하다. 이에 따라 공통 transactions 계약과 API transaction-time.ts도 변경한다.
- 발생 지역 날짜와 장부 날짜를 혼동하지 않도록 시각 정정 날짜 입력은 비워 둔다. 날짜만 지정하는 경우에는 기존 장부 날짜를 보여 준다.
- 로컬 커밋: a61f782(구현), 6a2ef0f(리뷰에서 찾은 목록 갱신 경합 보완). 원격 푸시 없음.
- 최종 증거·제한: `docs/status/2026-11-03-notification-occurrence-time.ko.md`.
