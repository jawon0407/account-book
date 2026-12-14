# 알림 저장 시간대 안내 복구 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** 새 계정의 시간대 미설정 오류를 일반 서버 오류가 아닌 설정 안내로 전달하고 기존 거주 기준 화면으로 복구한다.

**Architecture:** API의 기존 409 계약을 BFF가 보존한다. 모바일 uploader는 확정 시간대 거절을 불확정 저장과 분리하고 runtime은 안전 중지를 확인한 뒤 복구 동작을 노출한다. 기존 거주 기준 화면과 계정 전용 workspace를 재사용하며 복귀만 수행하고 자동 시작/재전송하지 않는다.

**Tech Stack:** TypeScript, Next BFF, React Native, Vitest, 기존 로컬 PostgreSQL 통합 시험.

**Spec:** `docs/status/2026-11-02-notification-storage-device.ko.md`의 발견 결함 및 현재 사용자 요청.

## Global Constraints

- 합성 전용 저장, 실제 금융 알림/운영 DB 제외. 스키마·권한·의존성 변경 없음.
- 시간대는 사용자 선택. OS 시간대를 자동 저장하지 않는다.
- 불확정 POST는 기존 방식대로 동일 접수 한 번 조회; 확정 409에는 조회/ack/재전송 없음.
- 네이티브 중지 실패 안내, 계정·실행 세대 경계 유지.
- 첫 커밋 `08b413d`는 이전 검증 문서만. 보완 코드는 별도 커밋. 푸시 없음.

## Review Focus

1. 시간대 코드와 HTTP 상태가 불일치하면 설정 완료나 안전한 거절로 오인하지 않는다.
2. 응답 유실 뒤 GET의 시간대 오류는 원래 POST의 저장 여부를 확정하지 못한다.
3. 중지 실패나 계정 변경 시 복구 안내가 안전 경고를 덮지 않는다.
4. 거주 기준 화면의 저장/취소/뒤로가기는 진입 화면으로 돌아가며 수기 초안을 보존한다.
5. 설정 요청 실패·설정 진입 시 조회 실패·다른 화면 이동 후 늦은 응답은 수집 자동 시작이나 잘못된 복귀를 만들지 않는다.

## Task 1: 시간대 오류 전달과 수동 복구

**Files:**
- Modify: `apps/web/src/server/core/http-boundary.ts`
- Modify: `apps/mobile/src/collector/notification-uploader.ts`, `collection-runtime.ts`
- Modify: `apps/mobile/src/ledger/manual-workspace.ts`
- Modify: `apps/mobile/src/ui/collection-runtime-panel.tsx`, `collector-screen.tsx`, `ledger-flow.tsx`, `residence-screen.tsx`
- Test: 기존 `http-boundary.test.ts`, `notification-uploader.test.ts`, `collection-runtime.test.ts`, `manual-workspace.test.ts` 및 `tests/database/notification-http-chain.test.ts`, 신규 `residence-screen.test.ts`
- Docs: 이 계획과 `docs/status/2026-11-03-notification-time-recovery.ko.md`

**Interfaces:**
- BFF `upstreamFailure(input,status,read)`에 기존 `LEDGER_TIME_SETUP_REQUIRED`/`LEDGER_TIME_REVIEW_REQUIRED`와 409의 일치만 허용.
- uploader의 `sendOne` 결과에 `time-setup-required`/`time-review-required` 추가. POST의 검증된 `ClientError`+409에서만 반환.
- runtime 상태에 선택적 `recovery: "residence"` 추가. 중지 성공 이후에만 노출.
- workspace `residenceReturnTo: "manual"|"collector"`, `returnFromResidence()`로 저장·취소·OS 뒤로가기의 동일 복귀 정책 사용.

- [x] 기존 시험에 시간대 오류 보존/오류 상태 불일치 거절, uploader 확정 거절/조회 불확정 구분, runtime 안전 중지, 거주 기준 복귀 시험을 추가한다.
- [x] 변경 전 시험을 실행해 기존 502/일반 불확정 처리/수기 화면 복귀 때문에 실패하는지 확인한다. 7건 실패 재현.
- [x] 최소 구현 후 해당 시험을 재실행한다. 최종 관련 시험 80건 통과. 리뷰에서 찾은 초기 조회 실패 안내 누락도 실패 재현 후 보완.
- [x] 로컬 DB HTTP chain에서 시간대 없음→409·DB0→명시 설정→새 이벤트 저장을 대조한다. 3건 통과, 운영 DB 사용 없음.
- [x] `pnpm test` 2,491건, `pnpm typecheck`, 소스 lint 통과. PC Playwright 로그인·거래 목록 확인. USB 0대로 새 모바일 UI 실기기 재검증은 대기.
- [x] qa·review·cso로 범위를 구분해 검토한다. QA 증거 pass, 독립 재리뷰 남은 변경사항 없음, CSO 부분 정적 검사(실행형 검사 제약 별도).
- [x] 결과·다음 작업을 문서와 Notion에 기록한다. 보완 커밋은 검증 결과를 포함해 마지막에 생성한다.

## 실행 기록

- 사전 확인: 이전 실기기 실패 근거와 현재 코드 일치. 공유 오류 목록 누락 및 uploader의 확정 409 일반화가 원인.
- 실행 방식: 사용자의 반복 승인 생략 요청에 따라 현재 작업 공간에서 직접 실행하고 마지막에 독립 리뷰한다.
- 다음 단계: 최신 Android 화면 코드 빌드 확인 → 연결 시 시간대 미설정 계정의 설정 이동·복귀와 새 합성 알림 저장 실기기 확인. 실제 금융 알림 저장/백그라운드 수집은 계속 비활성.
