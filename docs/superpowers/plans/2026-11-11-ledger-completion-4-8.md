# 개인 가계부 4–8단계 실행 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. 기능 묶음 구현 후 검사를 일괄 실행한다는 사용자 지시가 TDD 순서보다 우선한다.

**Goal:** 알림 원장을 이체·구매·환불·복구·통계와 연결하고 PC 관리 및 모바일 진입을 완성한 뒤 출시 가능 여부를 증거로 판단한다.

**Architecture:** 실제 입출금 원장은 유지하고 관계·환불 배분·시작 잔액을 별도 저장한다. 기존 Next BFF → NestJS → 최소 권한 PostgreSQL 경계를 재사용한다. 거래 관계 변경은 사용자 잠금 → ID순 거래 잠금 → 관계 검증 순서로 직렬화하며 기존 version 계약을 유지한다.

**Tech Stack:** TypeScript, React Native/Expo Android, Next.js, NestJS/Fastify, PostgreSQL, Zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-13-notification-ledger-data-flow-design.md` 및 2026-11-11 사용자가 다시 제공한 1–8 목록.

## Global Constraints

- 기존 기능 브랜치/worktree 재사용. 원격 push 보류. 로컬 커밋은 검증 후 작업별로 생성한다.
- 합성 시험만으로 실제 금융앱·문자·카카오톡 전체 지원을 선언하지 않는다. 1–3은 최종 APK/실제 형식/잠금·안내 검증이 남은 부분 완료 상태다.
- PC는 조회·기존 거래 편집·삭제·복구·계좌/카테고리/규칙 관리. 새로운 수기 거래는 Android에서만 생성한다.
- 이체 연결은 기존 입출금 2건을 연결하며 반대편 거래를 만들어 내지 않는다. 서로 다른 날짜를 억지로 맞추지 않는다.
- 환불 N:M은 한 구매 묶음 안에서만 연결한다. 한 입금의 총 배분은 실제 입금액을 넘을 수 없다. 원지출보다 큰 환불은 명시적 초과 보상 확인을 요구하고 원금/보상 세부 구분은 선택이다.
- 삭제는 목록·집계 제외와 30일 복구를 뜻한다. 즉시 물리 삭제나 백업 즉시 제거를 약속하지 않는다.
- 원문 알림·비밀번호·토큰은 개발일지/로그/Notion에 기록하지 않는다.
- DB 변경은 추가형 SQL. 폐기용 로컬 DB 검증 후 별도 적용 계획을 작성하며 hosted 프로젝트에 자동 적용하지 않는다.
- OS 알림 접근은 사용자가 직접 허용한다. 실제 금융 알림을 합성 APK 시험 중 켜지 않는다.

## Review Focus

1. 같은 입금을 여러 환불 요청이 동시에 배분: 합산 초과 금지, 하나의 원장 금액만 집계.
2. 관계 작성 후 다른 기기에서 금액/방향 변경: 오래된 version 거부, 관계 무결성 파괴 금지.
3. 구매 묶음 삭제와 복구 경쟁/30일 경계: 전체 묶음 원자성, 원래 ID/날짜, 다른 구매 불변.
4. 시간대 변경·시각 미상·기준 시점과 같은 거래: 잔액을 확정값처럼 표시하거나 수입에 더하지 않음.
5. PC/모바일 교차 편집·세션 만료: 초안 보존/충돌 안내, 다른 계정으로 재전송 금지.

## 작업 규모 (착수 전 추정)

4–8은 대형 기능 묶음이다. 단순 UI 수정이 아니다. 4번의 저장/서버/화면, 5번 집계, 6번 PC, 7번 인증, 8번 출시 게이트를 별도 검토·커밋 단위로 분리한다. 아래 LOC는 구현 및 검사 결과로 조정하는 추정이며 완료 시각의 보장이 아니다.

- 시작 잔액만 약 10–15파일, 제품+시험 700–1,200줄. 별도 구현·검증 구간(개발자 작업량 기준 약 1–2일 상당)을 예상한다. 사용자가 승인한 A안을 유지하고 임의로 B안으로 축소하지 않는다.
- PC 기능 맞추기 약 23–27파일, 제품 1,000–1,500줄/시험 600–900줄. 기존 API를 재사용한다.
- 모바일 소셜 복귀는 브라우저 링크 추가가 아니라 일회용 PKCE 전달/회수 계약이 필요한 독립 보안 기능이다. 공급자 활성화·실제 콜백 검증과 코드 구현을 구분한다.

## Task 0: 막혔던 검증 회복

**Files:** `scripts/security/git-change-reader.mjs`, 새 `git-blob-batch.mjs`, `git-blob-batch.test.mjs`, 기존 검증 마무리 계획/보고.

- [x] Git blob 읽기 병목 재현; 제한시간/검사 범위를 줄이지 않고 batch reader로 바이트 동등성 유지.
- [x] 2026-11-11 관련 61개 및 전체 legacy 241개 통과. CLI 약 103초 → 약 2초(로컬 비교).
- [ ] 독립 review·최종 qa·cso 결과를 분리 기록. 최종 APK는 새 환경에서 다시 확인한다.

## Task 4: 거래 관계와 복구

**Files (create):**
- `packages/contracts/src/ledger-relations.ts`, `ledger-relations.test.ts`
- 새 `supabase/migrations/*_ledger_relationships.sql` (CLI로 파일명 생성)
- `packages/database/src/schema/ledger-relations.ts`
- `apps/api/src/ledger-relations/{ledger-relations.controller.ts,ledger-relations.repository.ts,relation-input.ts,relation-mapping.ts,purchase-commands.ts,transfer-commands.ts,trash-commands.ts}`
- `tests/database/ledger-relations-api.test.ts`, `ledger-relations-integrity.test.ts`
- `apps/mobile/src/ui/ledger-relations-screen.tsx`, `ledger-relations-edit-screen.tsx`, `ledger-relations-delete-screen.tsx`, `ledger-relations-picker.tsx`

**Files (modify):** contracts/schema exports, `apps/api/src/core/core.module.ts`, `transactions/transaction-changes.ts`, BFF core target/router, native/browser ledger API, 모바일 flow/management menu 및 상세화면.

**Interfaces:** 원장 ID+expectedVersion 배열을 입력으로 기존 거래를 연결. `transfer-links`는 출금ID/입금ID/원금; 차액은 출금에서만 수수료로 해석. `purchase-groups`는 제목/지출·입금 멤버/배분을 하나의 version 단위로 교체. `transaction-trash`는 미리보기에서 본 정확한 ID+version 집합을 삭제하고 batch ID 단위로 30일 이내 전부 복구.

- [x] 추가형 스키마/RLS/소유자 복합 FK/버전 및 금액 제약.
- [x] 이체·N:M 구매/환불 작성·조회·연결 해제 API. 관계 있는 거래의 금액/종류/계좌 수정은 관계를 먼저 정리하도록 409 처리; 메모·분류·시각 편집은 유지.
- [x] 연결 삭제 범위 미리보기 → 동일 범위/버전 재검증 → 묶음 soft delete. 삭제 전 상태가 바뀌면 409. 다른 구매로 연쇄 삭제하지 않는다.
- [x] 복구 목록 및 같은 ID/관계 복구. 정확히 30일이 되면 복구 불가. 기간 경과 자료 물리 purge는 운영 보존/백업 검토와 별도다.
- [x] 모바일 상세/관계/휴지통 UI 구현 및 PC 기존 거래 관리 경로. 목록 20/최대 50건 요약과 선택 상세 분리.
- [x] 기능 묶음 후 소유권·중복배분·경쟁수정·삭제/복구·시간 경계 DB/API 검사 및 PC Playwright 검증.
- [x] 모바일 부분 환불 UI 생성·저장·상세 재조회. 복합 원금/보상은 API로 확장 후 실기기 상세/통계를 확인했다(2026-11-11 후속 기록).
- [ ] 복합 N:M 배분 입력·편집 전 과정과 큰 목록의 다음 페이지 실기기 검사. 부분 환불 성공으로 대체하지 않음.

## Task 4b: 계좌별 시작 잔액

**Files:** 새 `packages/contracts/src/opening-baselines.ts`, DB schema/migration, `apps/api/src/accounts/opening-baselines.repository.ts`, controller 및 BFF/native client, 모바일/웹 계좌 설정 폼, DB/계약 시험.

**Interface:** 계좌별 optional signed amount(0 허용), UTC 기준 시점과 장부 기준 날짜, expectedVersion. 기존 opening_balance 행이 있다면 이중 적용하지 않도록 명시 이관/충돌 처리한다.

- [x] 별도 기준값 저장. 없는 값은 null, 명시적 0과 다르다.
- [x] 기준 시점 초과의 실제 움직임만 계산. 기준일 시각 미상 거래가 있으면 불확실성/확인 필요 표시; 날짜를 00:00으로 만들지 않는다.
- [x] 계좌별 입력/수정/해제와 ‘장부상 잔액’ 표시. 소비 카테고리 필터와 독립.
- [x] 기준 직전/같음/직후·미상·계좌 늦은 지정·음수·삭제복구 DB 검사, PC 입력 및 모바일 0원 지정 실기기 확인.

## Task 5: 집계·통계

**Files:** 새 `packages/contracts/src/ledger-summary.ts`, `apps/api/src/transactions/{ledger-summary.controller.ts,ledger-summary.repository.ts}`, BFF 경로/클라이언트, 모바일 `ledger-summary-screen.tsx`, 웹 summary 패널, DB/계약 시험.

**Interface:** 기존 목록과 같은 계좌/카테고리/from/to 조건. 기간 preset은 일/월요일 시작 주/월/년/직접범위 중 하나. 합계는 페이지 전체가 아니라 조건에 맞는 DB 전체 원장이다. 응답은 실제 입금/출금/순변동과 이체 원금/환불/비용을 구분한다.

- [x] 한 거래 한 번 집계, 관계 join으로 금액이 증식하지 않도록 사전 집계.
- [x] 환불은 실제 입금일, 지출은 실제 지출일 유지. 소비 순액은 별도 표시(출금 − 이체 원금 − 연결 환불, 명시 보상은 차감하지 않음).
- [x] bigint 계산 후 안전정수 검사, overflow를 조용히 반올림하지 않는다.
- [x] 일/주/월/년·직접범위·복수 필터·한쪽 이체·월넘김 환불·미지정/삭제 DB/단위 검사 및 PC 조건 일치 검사.
- [x] 최신 소비 순액을 포함한 모바일 전체/월별 합계와 월별 세부 지표 확인. 원금 환불 20,000원·보상 2,000원·소비순액 500원, API/DB 값과 일치.
- [ ] 모든 모바일 통계 기간·계좌·카테고리 필터 조합의 실기기 확인(기존 DB/PC 회귀와 구분).

## Task 6: PC 기능 맞추기

**Files (modify):** `apps/web/src/features/ledger/api.ts`, `shell.tsx`, `ledger.module.css`, `transactions/{transaction-filters.tsx,transaction-page.tsx}`, `tests/e2e/core/{playwright.config.ts,transaction-changes.spec.ts}`.
**Files (create):** `apps/web/src/app/app/{classification-rules,source-mappings,notification-reviews}/page.tsx`, features ledger의 `classification-rules-page.tsx`, `classification-rule-form.tsx`, `source-mappings-page.tsx`, `notification-reviews-page.tsx`, `review-transaction-picker.tsx`, `transactions/filter-model.ts`, 관련 시험, `tests/e2e/core/pc-parity.spec.ts`.

- [x] 복수 계좌/카테고리 + 단일 기간, 필터 변경 시 커서 초기화.
- [x] 규칙 기본 꺼짐·미리보기 무변경·출처 연결 관리, version 충돌 시 초안 보존.
- [x] 중복 목록과 기존 거래 연결. PC 새 거래 제한을 유지하므로 별개 확정/연결 해제는 모바일로 안내한다.
- [x] PC 변경은 Playwright 실제 브라우저 및 native API를 통한 교차 편집 충돌로 검증. 최종 25/25 통과.

## Task 7: 모바일 진입·화면

**Files:** `apps/mobile/src/auth/*`, `src/ui/login-screen.tsx`, 신규 진입/최초 설정 화면, `src/api/native-client.ts`, 기존 BFF native-auth 및 PKCE 저장 경계, 관련 contract/DB/auth 시험.

- [x] 회원가입·복구를 로그인 없이 진입 가능하게 연결, 제공자 비활성 상태를 정확하게 안내. 취소 후 비동기 요청 재확인 및 3개 회귀 통과.
- [x] 소셜은 브라우저 인증 → 앱에 일회용 코드 → 원래 앱의 PKCE로 redeem. URL에 web cookie/provider token/native 장기 token 금지. 신규 콜백 등록은 사용자 설정과 구분.
- [x] 시간대 최초 설정·선택적 수집·기본 오류/로딩/접근성 속성 구현. 최초 설정은 실기기 확인.
- [ ] 최종 모든 화면 큰 글자·스크린리더·실제 모바일 메일 및 소셜 복귀 검증.
- [x] provider 설정이 없는 실제 소셜 성공 시험은 미실행으로 기록하고 준비 완료와 성공을 혼동하지 않는다.

## Task 8: 출시 준비와 최종 검증

**Files:** `docs/status/2026-11-11-ledger-completion.ko.md`, 출시 체크리스트/환경변수 예시(값 없이), 기존 Android 패키징·CI·DB 이관 도구는 확인된 결함만 수정.

- [x] 최신 migration을 폐기용 DB에 적용하고 전체 실제 DB 검사 519건 통과.
- [ ] hosted migration 이력·적용 대상 대조 및 운영 업그레이드/복원 리허설.
- [ ] 합성/실제 빌드 플래그, release debug 차이, 서명키 외부 주입, 개인정보/탈퇴/복원/백업 계약을 점검.
- [ ] 기능 묶음 완료 후 lint/typecheck/tests/build/DB/PC Playwright 및 가능한 Android 합성 시험.
- [ ] `review` 독립 코드 검토 → `qa` 기능 증거 → `cso` 격리 보안 감사. 수정 시 영향 범위 재검증.
- [ ] 로컬 커밋과 Notion 결과. 원격 CI는 기존 결과 확인까지만; 새 변경의 원격 CI는 push 보류가 해제되기 전 미실행이다.
- [ ] 실제 운영 DB/서비스/앱스토어 배포는 대상·서명키·계약/정책·최종 공개 승인이 확인될 때만 진행한다.

## 실행/검증 명령

런타임은 `output/mobile-local/runtime/node.exe`, `output/ledger-runtime/pnpm.cmd`를 우선 사용한다. PATH에 전자의 디렉터리를 넣는다.

- `pnpm lint`, `pnpm typecheck`, `pnpm test:workspace`, `pnpm test:legacy`, `pnpm build`
- `pnpm --filter @account-book/database-tests test` (폐기용 localhost DB만)
- `pnpm --filter @account-book/e2e test:core`
- Android는 기존 합성-only 빌드/설치 도구 및 foreground 확인 경계를 사용한다. 실제 권한 조작은 사용자에게 맡긴다.

완료 체크는 실행 결과가 있는 항목에만 한다. 서버/API 기반만 구현한 항목은 화면·실기기까지 완료했다고 표시하지 않는다.
