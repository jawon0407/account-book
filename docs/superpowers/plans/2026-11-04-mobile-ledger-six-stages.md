# 모바일 개인 장부 6단계 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. 사용자 승인한 1→6 순서를 유지한다. 기능 묶음 구현 후 테스트를 작성·실행하며 TDD 수행으로 보고하지 않는다. 로컬 커밋 허용, 원격 push 금지.

**Goal:** 모바일에서 계좌/분류 관리부터 미분류 정리, 검색, 알림 계좌 연결, 중복 검토, 선택형 자동분류까지 이어지는 개인 장부를 구현한다.

**Architecture:** 기존 React Native/Expo → 인증된 native BFF → NestJS → PostgreSQL 최소 권한/RLS 경계를 유지한다. 기존 거래 ID를 갱신하고 원문 알림은 보관하지 않는다. 단계마다 구현/검증/실기기/배포 상태를 별도로 기록한다.

**Tech Stack:** TypeScript, React Native/Expo, Next.js BFF, NestJS, Zod, PostgreSQL, Android Kotlin.

**Spec:** `docs/superpowers/specs/2026-10-13-notification-ledger-data-flow-design.md`와 이후 동의·수집 계약, 2026-11-04 사용자 지시.

## Global Constraints

- 여러 기기 로그인, 계정당 수집 기기 1대; OS 권한은 사용자가 직접 설정한다.
- 미지정 계좌/미분류도 전체 입출금 합계에 포함한다. 계좌 등록은 장부 항목이며 은행 연결/명의 검증이 아니다.
- 요청 소유자는 인증에서 결정한다. 모든 쓰기에서 멱등성/expectedVersion/소유 관계를 기존 방식으로 검사한다.
- 알림 원문, OTP, 일반 대화, 실제 비밀을 로그/문서/Notion에 기록하지 않는다.
- 테스트는 기능 묶음 후 일괄. 사용자 미커밋 파일을 되돌리거나 전체 add하지 않는다.
- 원격 push, 운영 DB 적용, 실제 금융 알림 활성화는 로컬 구현 완료와 다르다. 합성 전용 검증을 유지한다.
- Figma는 참조이며 이번 기능 개발에서 시각 체계를 새로 설계하지 않는다.
- 실계좌 API, iOS, 공동 장부, AI 분석, 시작 잔액/환불 신규 구현은 이 계획의 범위가 아니다.

## Review Focus

1. 계정 변경 후 지연 응답이 다른 계정 화면에 노출되지 않는가.
2. 생성 응답 유실 후 새 UUID로 중복 생성하거나 성공을 실패로 단정하지 않는가.
3. 보관 항목의 기존 거래 관계를 보존하고 동시 수정 충돌에서 덮어쓰지 않는가.
4. 미분류 조회를 서버 전체 데이터에서 수행하며 필터 전환 시 커서가 섞이지 않는가.
5. 이름/금액만 같은 정상 반복 거래를 삭제하지 않고 수기 정정을 규칙이 덮어쓰지 않는가.

## Task 1: 계좌·카테고리 기본 관리

**Files:**
- Modify: `apps/mobile/src/api/native-ledger-client.ts`, `apps/mobile/src/auth/session-manager.ts`, `apps/mobile/src/ui/ledger-screen.tsx`
- Create: `apps/mobile/src/ledger/reference-management.ts`, `apps/mobile/src/ui/reference-management-screen.tsx`, `apps/mobile/src/ui/reference-editor.tsx`
- Tests after implementation: corresponding client/model/screen tests.

**Interfaces:** 기존 Create/Update/ArchiveAccountInput 및 CategoryInput, Account/Category schema. `SessionManager.createAccount/updateAccount/archiveAccount/createCategory/updateCategory/archiveCategory`; 목록은 `includeArchived` 선택 지원.

- [x] 생성·이름 수정·보관 API를 모바일 인증 경계에 연결한다.
- [x] 기존 Action/Field/ChoiceField를 재사용하는 관리 화면을 장부에서 연다. 보관은 과거 거래 삭제가 아님을 안내한다.
- [x] 실패/충돌/응답 불명에서는 입력을 보존하고 자동 재전송하지 않는다. 새 요청 중복을 차단한다.
- [x] 묶음 후 모바일 시험·타입/lint 및 독립 리뷰. 필요한 선행 거래 편집을 포함해 로컬 커밋했다.
- [ ] 새 APK 실기기 확인은 별도 검증으로 남긴다.

## Task 2: 미분류 거래 서버 조회

**Files:** `packages/contracts/src/transactions.ts`, `apps/api/src/transactions/{transaction-query,transaction-cursor,transactions.repository}.ts`, `apps/web/src/server/core/transaction-target.ts`, `apps/mobile/src/api/native-client.ts`, `apps/mobile/src/auth/session-manager.ts`, `apps/mobile/src/ui/ledger-screen.tsx`와 신규 필터 컨트롤.

**Interface:** `review=unassigned_account|uncategorized|time_review` 선택 조회. 생략은 전체. 서버 SQL 조건과 커서 결속에 포함한다. 수입/지출만 미분류 대상으로 다룬다.

- [x] 계약·BFF·API·SQL에 같은 필터를 적용하고 전체 날짜/금액/방향은 유지한다.
- [x] 필터 전환 시 이전 목록/커서를 초기화하고 늦은 응답을 배제한다. 검토 목록 조회를 전체 목록 확인 영수증으로 승격하지 않는다.
- [x] 묶음 후 2페이지 이후 미분류·NULL·삭제·타인·필터 커서 불일치·시각 별도 상태 시험, 커밋.

## Task 3: 대·소분류와 복수/기간 필터

**Files:** `packages/contracts/src/{categories,transactions}.ts`, `packages/database/src/schema/ledger-categories.ts`, 신규 순방향 migration, `apps/api/src/categories/*`, 거래 query/cursor/repository, BFF transaction-target, 모바일 관리/편집/검색 화면.

**Interfaces:** nullable parentId; 최대 2단계, 같은 소유자/입출금 방향, 자기 참조/순환 불가. 기존 분류는 최상위로 보존. 계좌/카테고리 다중 선택은 각각 OR, 차원 사이는 AND. 날짜 모드 전체/일/주/월/년/직접범위 중 하나; 주는 월~일, 범위는 양끝 날짜 포함, 거주 시간대 기준.

- [x] migration과 API 계약을 먼저 함께 정리하고 로컬 DB에만 적용한다.
- [x] 계층 선택 UI와 서버 복수 필터/커서 결속을 연결한다. 선택 없음은 전체, 전체와 개별값 동시 저장 금지.
- [x] 묶음 후 경계 날짜·시각 미상·카테고리 부모 보관·타인 관계·페이지 일관성 시험, 커밋.

## Task 4: 출처–장부 계좌 연결

**Files:** 신규 source-account-mapping 계약/DB migration/API repository/controller/BFF, 모바일 설정 UI, `apps/mobile/src/collector/notification-delivery.ts` 및 ingestion 경계.

**Interfaces:** 사용자별 출처 앱/판독 형식/부분 계좌 단서 또는 명시적 기본 연결. 패키지=은행으로 추측 금지. 여러 연결이 맞으면 accountId=null+확인 사유. 전체 계좌번호/원문 저장 금지.

- [x] 소유 관계·version·RLS가 있는 연결 관리와 최소 단서 전달 계약 구현.
- [x] 유일한 명시 규칙만 적용. 기존 원장 일괄 변경 금지.
- [x] 묶음 후 같은 뒷자리/외부은행 출처/보관 계좌/철회 경쟁 검증, 커밋. 실제 금융 앱 형식 검증은 별도이다.

## Task 5: 금융 형식 확대와 중복 검토

**Files:** Android `notification-access` 판독기·모델·서비스, native DTO, notification ingestion 계약/접수 DB/repository, 신규 후보 확인 API/화면.

**Interfaces:** 실제 계좌 이동이 확인된 형식만 기록. 카드 승인/청구 예정/취소 안내는 거래 생성하지 않는다. 다른 source의 같은 활성 기기 쌍만 5000ms 이내+상대/방향/금액 일치+계좌/본문 시각 모순 없음+유일 1:1일 때 연결. 늦거나 모호한 알림은 후보로 두고 추가 집계하지 않는다.

- [x] KB/카카오뱅크/토스 및 명확한 금융 SMS/카카오톡 형식별 합성 fixture 기반 판독을 추가한다. 일반 대화는 저장하지 않는다.
- [x] 알림 수신/갱신/그룹 요약·동일 ID 멱등과 거래 중복 후보를 분리한다.
- [x] 사용자 동일/별개 확인, 원자적 후보 해소와 기존 수기 수정 보호 구현.
- [x] 묶음 후 동시 도착/지연/다중후보/동일 정상 반복/로그아웃·권한철회 테스트, 커밋. 실제 금융 수집은 별도 실기기 동의·검증 전 열지 않는다.

## Task 6: 명시적 선택형 자동분류

**Files:** 신규 classification-rule 계약/DB migration/NestJS/BFF, 모바일 규칙 관리와 거래 편집 연계, ingestion 후 분류 적용 경계.

**Interfaces:** 기본 꺼짐; 사용자가 저장한 규칙만 새 거래에 적용. 상대명 정확 일치/명시 별칭, 방향/계좌/출처 범위, 선택 금액 양끝 포함, 요일 OR+조건 AND, 시간 시작 포함·종료 제외, 자정 넘김 시작 요일. 시각 추정은 기본 금지, 복수 카테고리 충돌은 미분류.

- [x] 미리보기·명시 활성화·수정·비활성화·보관 분류 자동 비활성화 구현.
- [x] 과거 거래/사용자 수정 자동 덮어쓰기 금지, 분류 출처와 규칙 version 기록.
- [x] 묶음 후 경계·충돌·소유권·철회·카테고리 보관 시험 및 독립 코드 리뷰. 기능 변경 로컬 커밋, push 없음.
- [x] 단일 응답 1MiB와 일치하도록 계정당 규칙 100개 제한. 한도에서 기존 규칙 수정은 허용. 제어문자·단독 surrogate 입력 거부.
- [ ] 정식 QA/CSO/전체 pre-landing review 완료: QA는 무관한 미커밋 변경 보존으로 보류, CSO는 SNAPSHOT_RACE로 not assessed, 정식 review는 incomplete로 기록.

## 실행 기록

- 2026-11-04: 시작 HEAD 13279f1, 기존 기능 worktree `feature/bank-state-transitions` 재사용. 이전 거래 정리/실행기/문서 미커밋 변경 확인.
- Ruling: 사용자 지시로 승인 재질문 없이 기존 설계에 따른 순차 구현. 테스트 선행 대신 묶음 완료 후 검증.
- Ruling: 기존 모바일 거래 편집은 이번 관리 화면과 연결되는 선행 기능이므로 검증 뒤 함께 명시 커밋 가능; 실행기/무관 문서는 자동 포함하지 않음.
- Ruling: 디자인은 현재 모바일 theme/form-controls 유지. 전체 리디자인/새 Figma 편집 없음.
- 상태: 1~6단계 로컬 구현 및 기능 묶음 검증 완료. 새 APK/실기기/PC 시각 검증, 운영 DB 적용, 실제 금융 알림 활성화는 미실시. 상세 증거와 정식 감사 제한은 `docs/status/2026-11-04-mobile-ledger-six-stages.ko.md`.
