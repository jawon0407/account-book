# 미지원 금융 알림 역할 표시·형식 제안 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Android에서 거래 한 건을 중복 없이 보완하고, 별도 선택으로 실제 값 없는 알림 구조만 제안한다. 운영자가 검증·승인한 규칙만 다음 버전부터 사용한다.

**Architecture:** 내 거래 편집, 기기 내 역할 선택, 서버의 형식 제안을 서로 다른 데이터와 권한으로 처리한다. 기존 거래 API와 규칙 기반 판독기를 재사용한다. AI는 운영자 검토용 규칙 후보를 만들 뿐 실행 중 앱·금융 거래 DB에 접근하지 않는다.

**Tech Stack:** Expo/React Native, TypeScript·Zod, Kotlin, Next.js Android BFF, NestJS, PostgreSQL·Drizzle, Vitest 및 기존 Kotlin 시험기. 런타임 AI SDK 추가 없음.

**Spec:** [승인 설계: 미지원 금융 알림 형식 제안](../specs/2026-11-26-notification-pattern-feedback-design.md) (기준 커밋 `1e81c58`).

## Global Constraints

- 원문·부분 문자열·실제 숫자·자유 설명·거래 식별자를 제안 payload나 로그에 넣지 않는다. 뒤로 가기·계정 변경·화면 잠금·백그라운드 전환 시 원문 초안 폐기. 제안과 장부 저장은 독립적이다.
- 미승인 제안은 제출 후 **30일 이내** 만료. 검토 전 본인 삭제, 계정 삭제 시 잔여 제안 삭제. 승인된 규칙에는 제출자·거래 링크를 남기지 않는다.
- 실제 알림 수집은 기존 **KB 한정 파일럿** 그대로. 이번 계획의 입력·테스트는 전부 합성. 무단 외부 AI 전송, 자동 재전송, 원격 코드 실행, 등록 규칙의 과거 소급 적용은 없다.
- 연도 없는 거래 시각은 수신 시각 대체 및 확인 필요를 유지한다. 개인 소비 카테고리 자동분류와 은행 형식 판독을 섞지 않는다.

## Review Focus

1. 같은 금액이 두 번 나올 때 선택한 위치만 바뀌고, 잔액·수수료를 출금액으로 추정하지 않는다 (§3, §6).
2. PC 수정·삭제, 저장 직전 새 알림, 성공 응답 유실 또는 재탭에도 중복·덮어쓰기 없음 (§1, §2).
3. 화면 잠금·계정 교체·Android 최근 앱 화면에 이전 사용자의 초안이 보이지 않는다 (§3, §5).
4. 미선택 상호, 자유 설명, 이모지 주변의 부분 선택이나 반복 공백으로 원문·원래 길이가 새지 않는다 (§3, §4).
5. 탈퇴·제안 철회와 승인 작업이 겹치거나 AI가 실패해도 다른 사용자나 이미 기록한 장부는 바뀌지 않는다 (§4–§6).

---

### 실행 전 기준과 파일 지도

작업 트리: `.worktrees/ledger-public-contracts`. 기존 KB 판독·수집 파일에 미커밋 변경과 별도 스테이징이 있다. 시작 시 `git status --short`, `git diff --cached --name-only`, 대상 파일 diff로 기준을 기록한다. 기존 변경을 되돌리거나 같은 파일 전체를 무심코 커밋하지 않는다. 아래 로컬 커밋은 해당 작업의 변경만 포함하고 푸시하지 않는다.

아래에서 `UI=` `apps/mobile/src/ui/`, `M=` `apps/mobile/src/`, `C=` `packages/contracts/src/`, `A=` `apps/api/src/`, `W=` `apps/web/src/`, `D=` `tests/database/`, `K=` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/`. 각 Files의 경로는 해당 접두사 기준이다. BFF 변경 전 `apps/web/AGENTS.md`가 지정한 로컬 Next.js 문서를 확인한다. 실행은 ① 장부 보완(§1–2), ② 형식 제안(§3–5), ③ 규칙 검증(§6)의 세 묶음. 기능 묶음별로 관련 시험을 함께 실행하고 전체 회귀는 마지막에 한 번 수행한다.

### Task 1: 기존 거래의 ‘거래 정보 보완’

**Files:** 수정 `UI/ledger-screen.tsx`, `UI/transaction-edit-screen.tsx`, `UI/transaction-edit-model.ts`; 시험 `UI/transaction-edit-screen.test.ts`. 시각 정정은 기존 `UI/transaction-time-review-screen.tsx`로 연결한다.
**Interfaces:** 기존 `TransactionEditDraft` 및 `UpdateTransactionInputSchema` 재사용. 실제 행의 ID·version·수정할 필드만 받는다. ‘형식 제안’ 초안은 이 함수에 전달할 수 없다.

- [x] 합성 출금의 상대명만 보완: 수정 요청 한 건, 본문 `{expectedVersion:3,counterpartyName:"가상상점"}`. 거래 수·방향·금액 유지, 새 거래·형식 제안 없음. 충돌·삭제 뒤 재조회 전 재저장 없음.
- [x] `pnpm --filter @account-book/mobile exec vitest run src/ui/transaction-edit-screen.test.ts`로 미구현 실패 확인 후 통과. 장부의 실제 행에서 진입하고 변경 전후를 확인해야 저장된다. 합성 예시를 편집기로 복사하지 않는다.
- [x] 로컬 커밋: `feat(mobile): confirm targeted edits on a saved notification transaction`.

### 2. 수기 신규 거래와 지연 알림의 중복 경계

**Files:** 수정 `C/transactions.ts`, `C/errors.ts`, `A/transactions/transactions.repository.ts`, `A/transactions/transactions.controller.ts`, `A/notification-transactions/notification-matching.ts`, `W/server/core/operations.ts`, `M/api/native-ledger-client.ts`, `UI/manual-entry-screen.tsx`; 신규 `A/transactions/manual-candidates.ts`, `W/app/api/native/transactions/candidates/route.ts`, `D/manual-candidate-race.test.ts`. 기존 생성 경로·응답 호환을 유지한다.
**Interfaces:** 새 피드백 진입점 전용 `POST /api/native/transactions/candidates` → `{candidates:[{id,version}], snapshot, hasMore}`; 실제 행 표시에는 기존 소유자 거래 조회 사용. 생성 시 기존 idempotencyKey에 선택한 `candidateSnapshot`을 함께 보내며, 후보 변경은 409 → 새로 확인. 같은 거래=§1, 별개=명시적 생성, 보류=쓰기 없음.

- [ ] 테스트: 동일 사용자·입출금 방향·원화 금액·장부 날짜의 후보만 제시하고 상대명 누락은 후보 제외 사유가 아니다. 자정 경계는 기준 날짜 ±1일 후보로 넓히되 자동 연결하지 않는다. 21개를 조회해 20개 초과 시 결과를 확정하지 말고 기존 기간/계좌 검색에서 식별하도록 한다. 타 사용자 후보 0.
- [ ] 테스트: 목록 확인과 저장 사이 새 KB 알림 삽입 → 409/새 생성 0; 수기 쓰기가 먼저 성공하고 KB 알림이 뒤늦게 오면 자동 추가가 아니라 기존 후보 확인 → 동일 건 확정 후 장부 1건. 서로 다른 동액 거래는 별개 선택 후 2건. 동일 키 성공 재시도는 이전 결과 반환.
- [ ] 로컬 합성 DB에서 `pnpm --filter @account-book/database-tests exec vitest run manual-candidate-race.test.ts`로 RED 확인. 정렬한 후보 ID/버전·입력 범위로 snapshot 결정, 기존 알림 접수와 같은 사용자 잠금 안에서 재검사한다. 기존 매칭의 ‘상대명 없음 → 즉시 반환’ 경로에서도 수기 후보를 **확인용으로만** 찾는다. 일반 수기/PC 편집 호환을 회귀 검사한다.
- [ ] 같은 DB 시험 PASS 및 모바일 3선택 동작 확인 후 로컬 커밋: `feat(ledger): recheck manual candidates before saving`.

### 3. 원문을 보내지 않는 역할 선택·미리보기

**Files:** 신규 `C/pattern-feedback.ts`, `C/pattern-feedback.test.ts`, `M/feedback/template-draft.ts`, `M/feedback/template-draft.test.ts`, `UI/pattern-feedback-screen.tsx`; 수정 `C/index.ts`, `UI/ledger-flow.tsx`, `K/NotificationAccessModule.kt`. 민감 입력 화면의 Android 보호는 기존 로컬 모듈을 사용한다.
**Interfaces:** 기기 전용 `RoleSpan={part:'title'|'body',start:number,end:number,role:Role}` (UTF-16, end 제외), `buildTemplate(draft:PrivateDraft):FeedbackTemplate | null`. 전송용 `FeedbackTemplate={v:1,source,kind,title:Token[],body:Token[],expectation,hints:Hint[]}`. source는 KB/토스/카카오페이 enum; kind는 계좌거래/카드안내/송금안내/기타, expectation은 입금/출금/확인/제외. 개인 ID·문자열 리터럴·원문 위치가 들어갈 타입은 없다.
- [ ] 테스트: 같은 숫자 두 곳 중 사용자가 선택한 쪽만 거래 금액, 다른 쪽은 잔액 또는 UNKNOWN. 선택한 역할/고정 금융 키워드/구분자 ID만 허용. 미선택 텍스트와 숫자 덩어리는 UNKNOWN 하나로, 연속 공백은 SPACE 하나, 줄바꿈은 BREAK로 구분한다. 겹치는 범위·깨진 문자 경계는 제출 불가. 아무 값 없이도 역할 칩으로 동일한 구조를 조립 가능.
- [ ] `pnpm --filter @account-book/mobile exec vitest run src/feedback/template-draft.test.ts`와 `pnpm --filter @account-book/contracts exec vitest run src/pattern-feedback.test.ts`에서 RED 확인. 로컬 원문과 편집용 자유 메모는 저장소·네트워크·오류 로그에서 제외하고, 제출 전 사용자가 허용된 힌트(같은 줄/다음 줄/앞/뒤/잔액 제외)를 고른다.
- [ ] 편집 UI: 직접 입력/사용자 붙여넣기, 범위 또는 접근성 구간 목록, 선택 해제/수정, 숨김·종료 시 초안 폐기 사전 안내. 실제 거래를 먼저 선택한 **보완 모드**에서는 본인이 넣은 실제 문구에서 선택한 상대명만 §1의 변경 미리보기에 제시하고 확정 전에는 쓰지 않는다. 별개 **형식 제안 모드**에서 선택한 값으로는 거래 초안을 만들지 않는다. 같은 역할 선택기를 사용하되 모드 간 이동 시 새 초안을 만든다.
- [ ] 로그인 계정 epoch 변경·화면 이탈·잠금·background에서 메모리와 선택 해제. 민감 화면을 보이기 **전** Android 캡처/최근 앱 보호를 적용하고 화면 종료 시 기존 보호 소유권을 복구한다. 자유 설명·원래 값은 형식 미리보기에서 제외. OTP·일반 광고 문구를 등록 대상으로 제안하지 않는다.
- [ ] 두 시험 PASS 및 합성 예시 실기기 잠금/앱 전환·TalkBack 확인 후 로컬 커밋: `feat(mobile): annotate local samples without exporting their text`.

### 4. 제안 전용 인증·보관 API

**Files:** 신규 `supabase/migrations/20261126000001_notification_pattern_feedback.sql`, `packages/database/src/schema/pattern-feedback.ts`, `A/pattern-feedback/pattern-feedback.controller.ts`, `A/pattern-feedback/pattern-feedback.repository.ts`, `D/pattern-feedback.test.ts`, `scripts/pattern-feedback/expire.mjs`. 수정 `packages/database/src/index.ts`, `C/pattern-feedback.ts`, `C/internal-api.ts`, `A/core/core.module.ts`, `W/server/core/operations.ts`; 신규 native 라우트 `W/app/api/native/pattern-feedback/route.ts`·`[id]/route.ts`(같은 디렉터리). 장부/알림 접수 API는 제안 데이터를 받지 않는다.
**Interfaces:** Android 사용자 전용 `POST /api/native/pattern-feedback` ← `{requestId,template}`; `GET /api/native/pattern-feedback` → 본인의 최근 상태 목록, `DELETE /api/native/pattern-feedback/:id` → 검토 전 건만 취소. BFF→Nest `/v1/pattern-feedback`, 인증 주체에서 userId 결정, 독립 read/write scope. 운영 검토 권한을 일반 앱 토큰에 주지 않는다.
- [ ] 테스트: enum 외 토큰·정의하지 않은 키·자유 문자열·비정상 순서·상충 역할 불허, 제목/본문 각각 최대 128토큰·힌트 최대 8개. 다른 사용자의 조회/삭제 거부, 같은 소유자+요청 키 동일 내용 재시도 1건, 내용 변경 409. 권장 기본값 계정당 신규 10건/24시간, 재시도는 추가 소모 0. 제출해도 거래/접수 건수 모두 불변.
- [ ] `pnpm --filter @account-book/database-tests exec vitest run pattern-feedback.test.ts`로 RED 확인. 전용 표는 소유자·제안 ID·요청 키·검증된 템플릿·상태·생성/만료 시각만 보유. RLS와 사용자별 원자적 쓰기 적용. 운영 검토/철회가 경합하면 한쪽만 성공. 거절 시 제안 제거, 승인은 식별자 없는 규칙 후보/합성 사례만 분리하고 원 제안 제거. 계정 삭제(논리 삭제 포함)와 연동한다.
- [ ] 미승인 제안은 조회/승인 시 만료 검사와 별개로 삭제 작업을 배치한다. 매시간 실행, 29일 경과분부터 제거해 30일 한도에 여유를 두고 실패 경보·재실행을 점검한다. 30일 정책을 지킬 실행 주체/스케줄이 없는 환경에서는 접수 기능을 켜지 않는다. 시험: 타 계정 격리, 탈퇴, 철회/승인 경쟁, 30일 제안 0건. 로컬 합성 DB 마이그레이션과 위 시험 PASS 후 로컬 커밋: `feat(api): accept bounded private pattern proposals`.

### 5. 사용자 확인 후에만 제안 제출

**Files:** 신규 `M/api/native-pattern-feedback-client.ts`, `M/feedback/submission.ts`, `M/feedback/submission.test.ts`; 수정 `UI/pattern-feedback-screen.tsx`, `UI/ledger-flow.tsx`, `UI/transaction-edit-screen.tsx`, `UI/manual-entry-screen.tsx`, `UI/collection-runtime-panel.tsx`. 미지원 안내에서는 과거 원문 없이 같은 진입점만 제공한다.
**Interfaces:** `submitApproved(template:FeedbackTemplate,requestId:string):Promise<{id:string,status:'pending'}>`는 마지막으로 미리 본 템플릿만 받는다. 미리보기 후 수정하면 다시 확인. 계정이 바뀌면 이전 콜백/결과를 무시한다.
- [ ] 테스트: 장부만 저장하면 제안 0, 제안만 하면 거래 쓰기 0, 취소/오프라인 시 자동 요청 0. 응답 유실 후 본인 목록에서 확인·사용자 명시 재시도만 허용. 같은 요청 키 재사용, 다른 계정에서 이전 응답 표시 0. 제안의 자유 메모에 적은 임의의 합성 문자열이 HTTP·로그 어느 쪽에도 없음.
- [ ] `pnpm --filter @account-book/mobile exec vitest run src/feedback/submission.test.ts` RED → 독립 제출 버튼·본인 제안 상태/철회·중복 클릭 잠금·접수 실패 안내 연결 → 같은 명령 PASS. URL 파라미터에 원문/메모를 넣지 않는다. 오프라인에서 ‘내 거래가 저장됐다’는 거짓 성공 문구도 표시하지 않는다.
- [ ] 로컬 커밋: `feat(mobile): submit only a reviewed pattern template`.

### 6. 검토된 규칙만 빌드에 반영하고 묶음 검증

**Files:** 신규 `scripts/pattern-feedback/review.mjs`, `scripts/pattern-feedback/review.test.mjs`, `docs/guides/pattern-feedback-review.ko.md`; 기존 `K/CashNotificationParser.kt`, `K/NotificationSourceParser.kt`, `apps/mobile/modules/notification-access/android/src/test/kotlin/FinancialFormatsTest.kt`와 `apps/mobile/tooling/test-notification-native.ps1`. 승인/비활성 이력은 버전 관리된 `scripts/pattern-feedback/rules.json`(신규)에 합성 사례 참조와 함께 남긴다.
**Interfaces:** 운영자 전용 `review.mjs export|approve|reject`는 권한 분리된 환경에서 실행. export는 검증된 템플릿·합성 기대값만 출력(사용자/거래/제안 ID 제외). AI 사용 불가면 대기. 승인 전에 후보의 변경 diff와 아래 회귀 결과를 사람이 확인한다. 앱은 번들에 포함된 규칙만 읽고 후보 JSON을 코드로 실행하지 않는다.
- [ ] 테스트: 합성 KB 한 줄/여러 줄에서 가상상점·출금액만 추출, 잔액/호칭은 상대명이 아님. 연도 없는 시각은 대체. 토스 자체 입금과 토스가 보여준 KB 체크 결제 구분. 카카오페이의 받는 계좌·수수료만으로 내 계좌 출금 생성 0. 거래 예정/OTP/광고/근거 상충은 장부 기록 0. KB 외 실기기 수집 허용 출처 변화 0.
- [ ] `node --test scripts/pattern-feedback/review.test.mjs`와 `& ./apps/mobile/tooling/test-notification-native.ps1 -JavaHome $env:JAVA_HOME -GradleCache $env:GRADLE_USER_HOME`에서 신규 사례 RED를 확인한다(로컬 JDK/Gradle 준비 상태 먼저 점검). 토큰만 담긴 후보를 승인된 개발 환경에서 검토하고 KB 예시를 첫 승격 대상으로 삼는다. 토스·카카오페이 예시는 합성 입력으로만 시험하며 인앱 활성화와 분리한다.
- [ ] 모델 제안 반려·비활성 버전에서는 기존 규칙 유지, 기존 장부 재처리 0. 위 두 시험 PASS. `pnpm build:packages`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:db`(일회용 합성 DB), APK 실기기 합성 시나리오(거래 1→1, 제안만 제출/철회, 최근 앱 보호) 결과를 나눠 기록한다. 실제 은행 송금·운영 배포·원격 CI는 이 검증의 대체나 전제 조건이 아니다.
- [ ] 로컬 커밋: `feat(parser): promote a reviewed synthetic KB pattern`. 기존 안전장치·수집 허용 목록을 바꾸지 않은 상태에서 독립 리뷰. 통과/실패 및 보류된 실기기 항목을 구분해 인계한다.
