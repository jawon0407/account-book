# 2026-11-04 Android 실기기 QA·코드·디자인 리뷰

> 후속 최신 상태: [디자인 보완·실기기 후속 검사](2026-11-04-device-design-followup.ko.md). 아래의 디자인 4건과 타입 오류는 해결했고 중복·검색·규칙 실기기 왕복을 추가 확인했다. 아래 내용은 그 이전 실행의 근거로 보존한다.

## 결론

승인된 서버 목록 오류 2건은 재현 → 수정 → 회귀 검사 → 독립 재리뷰를 마쳤다. 기본 자동 검사 2,604개와 별도 실제 DB 검사 28개가 통과했다. 실기기 검사는 앱이 전면에서 벗어나 일부만 완료했고 기존 DB 테스트의 TypeScript 오류 2개도 남았다. **전체 QA·분기 리뷰·출시 검증 완료는 아니다.** 원격 푸시·운영 Supabase 변경·실제 금융 알림 수집은 하지 않았다.

## 환경과 범위

- 기존 `ledger-public-contracts` 작업 트리, `feature/bank-state-transitions` 브랜치.
- `676ed83`: 사용자 승인 후 이전 실행기·문서·설정을 검토해 만든 로컬 기준 커밋.
- 요청한 `qa`, `review`, `design-review` 스킬 사용(설치 버전 1.95.5.0).
- 합성 시험 계정, 로컬 HTTPS BFF·NestJS·PostgreSQL, USB 연결 Android 1대만 사용.
- 실기기 DB의 기존 거래 2건을 보존하면서 마이그레이션 5개 적용. DB 회귀 검사는 이 DB와 다른 폐기용 DB에서 수행.
- Android 권한을 자동 변경하지 않았다. 마지막 확인에서 Account Book Dev의 알림 접근은 **꺼짐**이었다.

## 고친 오류

### 중복 확인 응답 한도

후보 50개 × 기존 거래 최대 20개를 한 응답으로 보내면 메모·상대명이 길 때 BFF 1MiB 제한을 넘는다. 실제 DB의 합법적 데이터로 **2,655,579바이트** 응답을 재현했다.

UTF-8 JSON 크기 512KiB 예산으로 페이지를 나누고 나머지 후보는 커서로 이어지게 수정했다. 모든 후보를 누락·중복 없이 조회하며 각 응답이 BFF 한도 아래인지 확인했다. 작은 목록의 기존 페이지 동작도 유지한다.

- 코드: `apps/api/src/notification-transactions/notification-reviews.repository.ts`
- 새 테스트: `tests/database/notification-list-limits.regression-1.test.ts`
- 로컬 커밋: `009d4ba`

### 알림–계좌 연결 1,001개 이후 조회 불가

목록 계약은 최대 1,000개인데 저장에는 제한이 없었다. 사용자 행 잠금으로 서로 다른 ID의 동시 생성도 직렬화하고, 한도에서는 신규 등록만 거절하도록 수정했다. 비활성 연결도 개수에 포함하며 기존 연결 조회·수정은 유지한다.

1,001번째 생성 거절, 1,000개 조회, 기존 연결 수정, 마지막 한 자리에 동시 등록 시 하나만 성공하는 것을 실제 DB에서 검증했다. 이미 운영 데이터가 한도를 넘었다면 별도 이관이 필요하며 이번에는 운영 데이터를 읽거나 삭제하지 않았다.

- 코드: `apps/api/src/source-mappings/source-mappings.repository.ts`
- 새 테스트: `tests/database/source-mapping-limits.regression-1.test.ts`
- 로컬 커밋: `2e36883`

두 버그의 회귀 3개는 수정 전 실패를 확인했다. 기존 테스트 파일은 변경하지 않았다. 수정 범위 독립 재리뷰에서 추가 발견은 없었다.

## 검사 결과

| 검사 | 결과 |
| --- | --- |
| 기본 `pnpm test` | 2,604개 통과: legacy 221, contracts 236, DB package 19, web 1,235, API 355, mobile 정책 15 + Vitest 432, E2E preflight 91 |
| 실제 PostgreSQL/RLS | 3파일 28개 통과: 신규 회귀 3 + 기존 알림 접수 25 |
| API TypeScript·빌드 | 통과 |
| 변경 파일 ESLint·diff 공백 검사 | 통과 |
| DB 테스트 TypeScript | 기존 `notification-ingestion-api.test.ts:665`, `:674`에서 nullable transactionId를 string에 전달하여 실패 |
| 전체 DB 통합·실제 PC Playwright·원격 CI·CSO | 이번 실행에서 미실시 |

최초 기본 검사 명령은 시스템 Node/pnpm 버전 불일치로 시작하지 못했다. 프로젝트 지정 Node 22.15.1·pnpm 11.9.0을 하위 명령까지 적용한 재실행이 통과했다. E2E preflight는 실제 브라우저 실행이 아니다. 이전 DB 477개 결과를 현재 검사 결과로 재사용하지 않는다.

## 실기기에서 확인한 결과

| 흐름 | 결과 |
| --- | --- |
| 합성 계정 재로그인·거래 조회 | 통과 |
| 계좌 관리 | 빈 이름 저장 비활성, 합성 은행 계좌 생성·목록 반영 확인 |
| 카테고리 관리 | 빈 이름 저장 비활성, 합성 지출 대분류 생성·목록 반영, 미저장 편집 닫기 확인창 확인 |
| 새 APK 설치·재실행 | 로그인 상태와 기존 거래 2건 복원 |
| 알림–계좌 연결 | 합성 출처 입력·시험 계좌 선택·비활성 연결 저장 확인 |
| 소분류·보관/복원·복수/기간 필터 | 이번 실기기에서는 끝까지 미확인 |
| 중복 후보 확정·규칙 미리보기·새 알림 자동 적용 | 자동 검사는 있으나 실기기 왕복 미완료 |
| 동의·권한·수집 시작/중지 | 권한을 켜지 않았고 이번 실행에서는 시험하지 않음 |

앱이 전면에서 벗어나면 즉시 조작을 중단했다. 사용자가 다시 열었다고 알려준 뒤에도 다른 앱이 전면인 상태가 반복되어 검사를 강행하지 않았다. 다른 앱의 내용은 읽지 않았다. 계좌·카테고리 생성은 최신 JS/기존 APK에서, 로그인 복원·연결 저장은 새 APK에서 확인했다.

합성 계좌·분류·비활성 연결은 재검사용으로 로컬 시험 DB에 남겼다. 시험 입력 중 생긴 합성 계좌명의 반복은 자동 입력 실수이며 앱의 중복 저장 버그가 아니다.

### 빌드 한계

Windows Ninja가 Gradle 캐시의 260자 초과 경로를 처리하지 못해 C++ 전체 빌드는 실패했다. 변경 없는 C++ 산출물을 재사용하고 최신 Kotlin 모듈을 포함해 APK 패키징·설치에 성공했다. **클린 빌드 통과를 뜻하지 않는다.**

- `SYNTHETIC_CAPTURE_ONLY=true`
- APK SHA-256: `DBAAD0EF26F72DF8DD39657D05754AAC345B322A29D88BCCC6FF59DAF22DE122`

## 디자인 리뷰 — 발견 사항, 아직 수정하지 않음

1. **중간 영향, 실기기 확인:** 거래 목록 위의 여러 관리 버튼이 약 40% 화면을 차지한다. `ledger-screen.tsx:122` 이후의 관리 동작을 별도 메뉴로 모으는 안을 권장한다.
2. **중간 영향, 소스 확인:** 규칙 요일 선택은 체크 글자만 표시하고 접근성 checked 상태가 없다. 다른 복수 선택 UI와 다르다. `classification-rule-fields.tsx:105`, `form-controls.tsx:48`.
3. **추가 확인 필요:** 계좌 연결·규칙·중복 확인 모달에 SafeAreaView가 없다. 연결 화면 상단 버튼 터치 영역이 상태 표시줄까지 올라오는 것은 확인했지만, 버튼이 작동하지 않는 결함은 재현하지 않았다. 작은 화면·큰 글꼴 검사가 필요하다.
4. **낮은 영향, 실기기 확인:** 금액이 `19,800원` 대신 `19800원`으로 표시된다. `ledger-presentation.ts:21`에 이미 BigInt 로케일 포맷이 있어 Android 런타임 차이를 점검해야 한다.

공통 색상·48dp 버튼·56dp 입력창은 일관되게 재사용한다. 기존 Bookify 방향을 변경하지 않았다. 전체 해상도/화면을 보지 않았으므로 디자인 총점이나 전체 접근성 PASS를 제시하지 않는다.

## 남은 작업과 리뷰 한계

- 전체 main 대비 변경 763파일을 모두 검토하지 않았다. 최신 묶음 우선 코드 리뷰와 수정 2건 재리뷰만 수행했으며 정식 pre-landing review는 **incomplete**다.
- Claude Code 외부 실행기가 없어 외부 모델 리뷰 미실시. 내부 독립 코드/디자인 리뷰가 이를 대체 완료한 것은 아니다.
- 모든 QA 기능·실패 경로·시각 체크포인트를 마치지 못했으므로 정식 전체 PASS가 아니다.
- 다음: 남은 실기기 왕복 → 기존 테스트 타입 오류 보완 → 안전 영역·요일 접근성·금액 표시 보완 → C++ 클린 빌드 재현성 해결 → 전체 QA/별도 보안 감사. 푸시는 계속 보류한다.

## 근거와 재실행

Git에서 제외된 `output/device-qa-20261104/`에 `charter.md`, `limits-red.log`, `limits-final.log`, `full-test-pinned.log`, `apk-build.log`, `apk-final-package.log`와 화면 캡처를 보관했다. 주요 캡처: `authenticated.png`, `category-saved.png`, `mapping-saved.png`, `new-apk-loaded.png`.

DB 회귀: `tests/database`에서 프로젝트 Node로 `vitest run notification-list-limits.regression-1.test.ts source-mapping-limits.regression-1.test.ts notification-ingestion-api.test.ts`. 고정 loopback 폐기용 TEST_DATABASE_URL과 TEST_DATABASE_DISPOSABLE 설정이 필요하며 운영 DB를 사용하면 안 된다.

Notion: https://app.notion.com/p/40e323168ba681f3979fc3c945d2eb4c
