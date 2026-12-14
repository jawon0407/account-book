# 2026-12-14 · 가계부 미푸시 및 미커밋 기능별 인벤토리

- 원본: `feature/bank-state-transitions` / `1282fa8`; 비교 원격 `8c15afe`. 기존 67커밋은 그대로 보존했다.
- 최초 상태: 추적 156개(작업본만 154개, 스테이지+작업본 1개, 스테이지만 1개), 미추적 203개. 총 359개.
- 357개 경로는 별도 로컬 브랜치 `codex/backlog-local-hold-20261214`의 10커밋에 보존했다. 중간 커밋이 각각 독립 빌드·출시 가능하다는 뜻은 아니다.
- 제외: 0바이트 `[options]`와 개발 서버가 바꾼 `apps/web/next-env.d.ts`. 원본의 두 스테이지 항목과 작업본은 변경하지 않았다. 이 인벤토리는 기준 집계 이후 새로 추가한 기록이다.
- 원격 검증 기준: `feature/profile-compatibility` / `c8030c3`. 충돌 해결과 테스트는 별도 진행하며, 보존 브랜치 자체는 그대로 푸시하지 않는다.
- 별도 통합 브랜치 `codex/backlog-integration-20261214` / `cffce0e`: 688경로를 13개 기능 커밋으로 재구성했다. 보안·프로필 호환 기준을 유지했다. 타입 검사, 린트, 앱·서버 워크스페이스 테스트 통과; 별도 깨끗한 체크아웃의 필수 보안 검사는 한글 폰트 크기에서 차단되어 전체 푸시는 보류다.
- 독립 검수 브랜치 `feature/review-backlog-preflight` / `7b544f0`: Android 원화 표시와 SOLID·DRY 작업 규칙(2커밋). 표준 검증 및 DB 455건·인증 E2E 10건·장부 E2E 19건·감사·보안 검사 통과 후 푸시했다. 원격 SHA 일치, GitHub Actions `49190897460`은 확인 시 진행 중이었다.

## 미커밋 변경 → 로컬 보존 커밋

| 책임 묶음 | 경로 | 로컬 보존 커밋 |
| --- | ---: | --- |
| Android 타이포그래피·스플래시·디자인 에셋 | 86 | `b74f560` |
| 인증·프로필·거주 국가/시간대 | 61 | `1e54a3f` |
| 장부와 거래 검토·관계·분류 화면 | 27 | `e1ce3d7` |
| 홈·달력·분석·준비된 탭 | 40 | `ec5fbe0` |
| 알림 파서·결제수단·백그라운드·중복 | 44 | `292700c` |
| 카드 결제 알림·실행 검수기 | 12 | `8c34fe2` |
| 은행 제한 파일럿·시험 문서 | 22 | `244ef66` |
| 합성 AI 검수 도구·다이어그램 | 29 | `76cb574` |
| 공통 연결부·잠금파일·통합 테스트 | 26 | `4fe839e` |
| 운영 규칙·PM 기록 | 10 | `3e583db` |
| 생성·빈 파일 제외 | 2 | 없음 |

## 통합 검수에서 볼 항목

1. 보안 패치가 적용된 pnpm 해상도와 CI 정책은 기존 브랜치를 기준으로 보존한다. 과거 Next.js 패치는 다시 적용하지 않는다.
2. 프로필 옛 클라이언트 호환, 별명과 거주지 동시 저장 정책, PATCH 성공 뒤 다시 읽기 실패 시 최신 값을 유지하는 동작을 교차 검사한다.
3. 알림 중복은 측정된 시간만으로 판정하지 않는다. 토스 전달과 직접 결제의 결제수단, 동일 거래 후보, 애매한 경우의 확인 필요 상태를 합성 픽스처로 각각 확인한다.
4. 승인된 세 은행 실입금 이력과 이번 합성 검수는 별도다. 실제 출금·카카오톡·문자·그 외 은행 검증 또는 전체 기기 승격은 표기하지 않는다.
5. 원본 359개에는 공통 진입점, API 계약 및 스키마, DB·브라우저 픽스처가 섞여 있다. 변경 경로 중복만으로 동일 기능이라고 가정하거나 파일 전체를 덮어쓰지 않는다.
6. 장부 초기 로딩 비용, 프로필 사진의 기존 8MiB·픽셀 수 경계, 실알림 미인식 경로는 각각 회귀 검증 범위를 구분한다.
7. 전체 통합본에는 10,414,588바이트의 Noto Sans KR 파일이 있다. 저장소의 Git blob 보안 검사 한도는 5MiB이므로 검사를 낮추거나 파일을 제외한 척하지 않는다. 승인된 앱 글꼴을 유지하는 배포 방식이 정해지기 전에는 이 파일이 포함된 통합 브랜치를 푸시하지 않는다.
   - 원본 파일 SHA-256: `194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252`. 후속 변경에서는 공식 버전·바이트·라이선스를 별도 빌드 자산 심사로 확인하고 앱에는 동일한 파일을 포함하는 안을 우선 검토한다.

## 기존 67커밋: 주기능별

### 합성 알림 수집·접수·거래시각 · 9개

- `dad6346` feat(mobile): add bounded synthetic notification delivery identities
- `355a1ae` docs: record notification delivery validation and next transport stage
- `e2a98e4` feat(notifications): connect consented synthetic mobile ingestion
- `0a087e7` test(notifications): verify chain typecheck policy and record results
- `08b413d` docs(notifications): record synthetic device storage verification
- `1f219eb` fix(notifications): guide missing-timezone recovery safely
- `a61f782` feat: parse notification occurrence time and confirm ledger timestamps
- `6a2ef0f` fix: block transaction time review during ledger pagination
- `13279f1` docs: record notification time verification and remaining audit gates

### 장부 참조·계좌 매핑·중복·분류 · 8개

- `000c806` feat(mobile): manage ledger references and review unclassified transactions
- `1112450` feat(ledger): add category hierarchy and multi-dimension filters
- `a427f34` feat(notifications): map sources to ledger accounts with renewed consent
- `c017040` feat(notifications): review duplicate evidence without double counting
- `5c6b0b8` feat(classification): add opt-in rules for new notification transactions
- `676ed83` chore(dev): preserve local mobile launcher and verification records
- `009d4ba` fix(notifications): bound duplicate review pages by response size
- `2e36883` fix(notifications): serialize source mapping capacity checks

### 개발 도구·Android 디자인·보안 검수기 · 8개

- `e2dddbf` docs(qa): record Android verification and review limitations
- `96faf70` fix(qa): DESIGN-01 consolidate mobile ledger management actions
- `d17d076` fix(qa): DESIGN-02 expose weekday checked accessibility state
- `b5cb364` fix(qa): DESIGN-03 respect safe areas in ledger modal flows
- `224ef0f` fix(qa): DESIGN-04 format exact KRW amounts on Android
- `91ea224` test(qa): narrow created notification receipt before ledger mutation
- `8a3019f` docs: record Android design fixes and physical-device verification
- `4648919` fix(security): batch Git blob reads without weakening scan boundaries

### 동의 기반 백그라운드 판독 · 4개

- `b8b528a` feat(android): add consent-bound background notification capture
- `8f83dac` docs: record background capture evidence and pending verification
- `9fefab1` docs: record synthetic foreground, background and lock-screen checks
- `595a50e` docs: record Android reauthorization and capture teardown checks

### 거래 관계·환불·요약 · 6개

- `22e1607` feat(ledger): connect transaction relations, summaries and cross-device management
- `de9fa19` docs: record ledger completion evidence and remaining release gates
- `4ae9f55` docs: record Android refund and summary verification
- `215726c` docs: scope Android capture and ledger closeout verification
- `376bfef` fix(mobile): flag incomplete refund splits and verify cross-period totals
- `b4786eb` docs: record device refund allocation and PC totals verification

### 카드 알림·권한·예약·재시도 · 19개

- `7a41e66` docs: define Android card payment due reminders
- `5665650` docs: plan synthetic Android card payment reminders
- `0966f20` feat(mobile): preserve synthetic NH and MG cash format baseline
- `9947cd3` feat(mobile): distinguish synthetic card bills from cash events
- `ad68f81` feat(mobile): check reminder authority without rotating the app login
- `25f24dc` fix(mobile): fence bill authority changes and normalize billing dates
- `554021c` feat(auth): check private reminder eligibility without refreshing login
- `867567e` fix(auth): withhold reminder verdict for unverified provider policies
- `27d91d0` docs: record Android reminder cold-start baseline
- `408a1c3` test(android): exercise reminder authority in an isolated cold-start job
- `c2b7c63` fix(android): bind cold-job proof and bundle current reminder contracts
- `f70c422` feat(android): schedule private daily card reminders and isolate retries
- `0dcf872` fix(android): reconcile bill receipts and purge only verified revoked scope
- `5960ded` docs: record scoped reminder revocation QA and remaining review cases
- `0bcb7d1` fix(android): expire overdue bills without permission and repair committed receipts
- `1a22099` fix(android): keep full bill storage retryable before receipt commit
- `7d2b41f` feat(mobile): show read-only bill reminder readiness in collector settings
- `759ec91` feat(mobile): add opt-in bill times and authenticated local details
- `5326b9a` docs: record stage three QA results and physical-device gate

### 교체한 구형 Next.js 패치 · 1개

- `53014cd` fix(web): patch Next.js to 16.4.6 and reject vulnerable resolutions

### KB 제한 파일럿 · 6개

- `0396a6e` docs: scope the opt-in KB pilot to one cash event and ten minutes
- `75ddc44` Restrict the local bank pilot to explicitly configured KB transactions
- `4ec684e` Stop the KB pilot after one transaction or ten minutes
- `ee207a2` Bind the offline KB pilot build and its manual capture window to a single local session
- `efa25be` Reject stale KB pilot bundles and bind device reads and stop confirmation to the server window
- `3867fe5` Prepare a disposable loopback-only authentication rehearsal and record release evidence

### 거래 정정·피드백·AI 합성 실험 · 6개

- `1e81c58` Docs: define opt-in feedback for unrecognized financial alerts
- `24bb113` Docs: plan transaction corrections and opt-in pattern feedback
- `c1bf3a9` feat(mobile): confirm targeted edits on a saved notification transaction
- `c9677ae` docs: define blind notification evaluation workflow and state
- `266aea6` docs: compare actual values in opt-in notification pilot
- `1282fa8` Verify synthetic KB model candidates with an isolated notification graph

## 최초 미커밋 359개: 경로 전체

` M` 작업본 수정 · `A ` 스테이지 추가 · `AM` 스테이지 추가와 추가 작업본 수정 · `??` 미추적.

### Android 타이포그래피·스플래시·디자인 에셋 · 86개

- ` M` `apps/mobile/app/_layout.tsx`
- ` M` `apps/mobile/src/ui/theme.ts`
- `??` `apps/mobile/assets/auth/divider.png`
- `??` `apps/mobile/assets/auth/eye.png`
- `??` `apps/mobile/assets/auth/google.png`
- `??` `apps/mobile/assets/auth/kakao.png`
- `??` `apps/mobile/assets/auth/login-logo.png`
- `??` `apps/mobile/assets/auth/reset-illustration.png`
- `??` `apps/mobile/assets/auth/splash-logo.png`
- `??` `apps/mobile/assets/auth/success-check.png`
- `??` `apps/mobile/assets/auth/success-illustration.png`
- `??` `apps/mobile/assets/navigation/analysis.png`
- `??` `apps/mobile/assets/navigation/analysis.svg`
- `??` `apps/mobile/assets/navigation/analysis@3x.png`
- `??` `apps/mobile/assets/navigation/default-avatar.png`
- `??` `apps/mobile/assets/navigation/default-avatar@3x.png`
- `??` `apps/mobile/assets/navigation/home.png`
- `??` `apps/mobile/assets/navigation/home.svg`
- `??` `apps/mobile/assets/navigation/home@3x.png`
- `??` `apps/mobile/assets/navigation/ledger.png`
- `??` `apps/mobile/assets/navigation/ledger.svg`
- `??` `apps/mobile/assets/navigation/ledger@3x.png`
- `??` `apps/mobile/assets/navigation/profile-bell.png`
- `??` `apps/mobile/assets/navigation/profile-bell@3x.png`
- `??` `apps/mobile/assets/navigation/profile-desktop.png`
- `??` `apps/mobile/assets/navigation/profile-desktop@3x.png`
- `??` `apps/mobile/assets/navigation/profile-help.png`
- `??` `apps/mobile/assets/navigation/profile-help@3x.png`
- `??` `apps/mobile/assets/navigation/profile-mail.png`
- `??` `apps/mobile/assets/navigation/profile-mail@3x.png`
- `??` `apps/mobile/assets/navigation/profile-next.png`
- `??` `apps/mobile/assets/navigation/profile-next@3x.png`
- `??` `apps/mobile/assets/navigation/profile-notice.png`
- `??` `apps/mobile/assets/navigation/profile-notice@3x.png`
- `??` `apps/mobile/assets/navigation/profile-settings.png`
- `??` `apps/mobile/assets/navigation/profile-settings@3x.png`
- `??` `apps/mobile/assets/navigation/profile.png`
- `??` `apps/mobile/assets/navigation/profile.svg`
- `??` `apps/mobile/assets/navigation/profile@3x.png`
- `??` `apps/mobile/assets/navigation/register-calendar.png`
- `??` `apps/mobile/assets/navigation/register-calendar.svg`
- `??` `apps/mobile/assets/navigation/register-calendar@3x.png`
- `??` `apps/mobile/assets/navigation/register-check.png`
- `??` `apps/mobile/assets/navigation/register-check.svg`
- `??` `apps/mobile/assets/navigation/register-check@3x.png`
- `??` `apps/mobile/assets/navigation/register-close.png`
- `??` `apps/mobile/assets/navigation/register-close.svg`
- `??` `apps/mobile/assets/navigation/register-close@3x.png`
- `??` `apps/mobile/assets/navigation/register-list.png`
- `??` `apps/mobile/assets/navigation/register-next.png`
- `??` `apps/mobile/assets/navigation/register-next.svg`
- `??` `apps/mobile/assets/navigation/register-next@3x.png`
- `??` `apps/mobile/assets/navigation/register-prev.png`
- `??` `apps/mobile/assets/navigation/register-prev.svg`
- `??` `apps/mobile/assets/navigation/register-prev@3x.png`
- `??` `apps/mobile/assets/navigation/register-search.png`
- `??` `apps/mobile/assets/navigation/register-search.svg`
- `??` `apps/mobile/assets/navigation/register-search@3x.png`
- `??` `apps/mobile/modules/brand-typography/README.md`
- `??` `apps/mobile/modules/brand-typography/android/build.gradle`
- `??` `apps/mobile/modules/brand-typography/android/src/main/AndroidManifest.xml`
- `??` `apps/mobile/modules/brand-typography/android/src/main/assets/licenses/Inter-OFL.txt`
- `??` `apps/mobile/modules/brand-typography/android/src/main/assets/licenses/NotoSans-OFL.txt`
- `??` `apps/mobile/modules/brand-typography/android/src/main/assets/licenses/NotoSansKR-OFL.txt`
- `??` `apps/mobile/modules/brand-typography/android/src/main/java/com/accountbook/typography/BrandTypographyPackage.kt`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/accountbook_inter.xml`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/accountbook_noto_kr.xml`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/accountbook_noto_sans.xml`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/inter_variable.ttf`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/noto_sans_kr_variable.ttf`
- `??` `apps/mobile/modules/brand-typography/android/src/main/res/font/noto_sans_variable.ttf`
- `??` `apps/mobile/modules/brand-typography/expo-module.config.json`
- `??` `apps/mobile/src/types/native-image.d.ts`
- `??` `apps/mobile/src/ui/app-typography.test.ts`
- `??` `apps/mobile/src/ui/app-typography.tsx`
- `??` `apps/mobile/src/ui/auth-font.ts`
- `??` `apps/mobile/src/ui/brand-font.android.ts`
- `??` `apps/mobile/src/ui/brand-font.ts`
- `??` `apps/mobile/tooling/brand-font.test.cjs`
- `??` `apps/mobile/tooling/brand-launch-resources.cjs`
- `??` `apps/mobile/tooling/brand-launch.test.cjs`
- `??` `apps/mobile/tooling/reminder-probe/verify-brand-launch.cjs`
- `??` `apps/mobile/tooling/with-brand-launch.cjs`
- `??` `docs/design/2026-11-30-four-tabs-v02.html`
- `??` `docs/guides/android-four-tab-device-check.ko.md`
- `??` `docs/status/2026-12-03-android-figma-parity.ko.md`

### 인증·프로필·거주 국가/시간대 · 61개

- ` M` `apps/api/src/profiles/profiles.repository.ts`
- ` M` `apps/mobile/src/auth/entry-flow.test.ts`
- ` M` `apps/mobile/src/auth/entry-flow.ts`
- ` M` `apps/mobile/src/auth/session-manager.test.ts`
- ` M` `apps/mobile/src/auth/session-manager.ts`
- ` M` `apps/mobile/src/ui/auth-entry-screen.tsx`
- ` M` `apps/mobile/src/ui/login-screen.tsx`
- ` M` `apps/mobile/src/ui/onboarding-screen.tsx`
- ` M` `apps/mobile/src/ui/residence-screen.tsx`
- ` M` `apps/web/src/components/auth/account-feedback.test.tsx`
- ` M` `apps/web/src/components/auth/auth-form.tsx`
- ` M` `apps/web/src/components/auth/auth-ui.test.tsx`
- ` M` `apps/web/src/server/auth/auth-provider-port.ts`
- ` M` `apps/web/src/server/auth/email-auth-service.ts`
- ` M` `apps/web/src/server/auth/password-recovery-service.test.ts`
- ` M` `apps/web/src/server/auth/password-recovery-service.ts`
- ` M` `apps/web/src/server/auth/supabase-auth-adapter.test.ts`
- ` M` `apps/web/src/server/auth/supabase-auth-adapter.ts`
- ` M` `apps/web/src/server/http/auth-controller.test.ts`
- ` M` `apps/web/src/server/http/auth-controller.ts`
- ` M` `apps/web/src/server/native-auth/native-entry-service.ts`
- ` M` `apps/web/src/server/native-auth/native-entry.test-fixture.ts`
- ` M` `apps/web/src/server/native-auth/native-entry.test.ts`
- ` M` `apps/web/src/server/security/token-envelope.ts`
- ` M` `packages/contracts/src/auth.ts`
- ` M` `packages/contracts/src/native-entry.test.ts`
- ` M` `packages/contracts/src/native-entry.ts`
- ` M` `packages/contracts/src/profiles.test.ts`
- ` M` `packages/contracts/src/profiles.ts`
- ` M` `packages/database/src/schema/identity.ts`
- ` M` `tests/database/auth-account-access.test.ts`
- ` M` `tests/database/profile-time-api.test.ts`
- ` M` `tests/e2e/core/auth-corrections.spec.ts`
- ` M` `tests/e2e/test-idp-server.ts`
- `??` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/ProfilePhotoContract.kt`
- `??` `apps/mobile/src/auth/email-preference.test.ts`
- `??` `apps/mobile/src/auth/email-preference.ts`
- `??` `apps/mobile/src/platform/profile-photo.test.ts`
- `??` `apps/mobile/src/platform/profile-photo.ts`
- `??` `apps/mobile/src/platform/text-size-preference.test.ts`
- `??` `apps/mobile/src/platform/text-size-preference.ts`
- `??` `apps/mobile/src/profile/device-profile.test.ts`
- `??` `apps/mobile/src/profile/device-profile.ts`
- `??` `apps/mobile/src/profile/optional-profile.test.ts`
- `??` `apps/mobile/src/profile/optional-profile.ts`
- `??` `apps/mobile/src/ui/auth-entry-screen.test.ts`
- `??` `apps/mobile/src/ui/auth-form.tsx`
- `??` `apps/mobile/src/ui/auth-journey.test.ts`
- `??` `apps/mobile/src/ui/environment-settings-screen.tsx`
- `??` `apps/mobile/src/ui/login-screen.test.ts`
- `??` `apps/mobile/src/ui/optional-profile-editor.tsx`
- `??` `apps/mobile/src/ui/residence-fields.tsx`
- `??` `apps/web/src/server/native-auth/native-registration.ts`
- `??` `docs/guides/android-auth-profile-design.ko.md`
- `??` `docs/superpowers/plans/2026-12-02-android-profile-settings-launch.md`
- `??` `docs/superpowers/specs/2026-12-02-android-text-size-residence-design.md`
- `??` `packages/contracts/src/residence-catalog.test.ts`
- `??` `packages/contracts/src/residence-catalog.ts`
- `??` `supabase/migrations/20261202074317_native_registration_identity.sql`
- `??` `supabase/migrations/20261202084320_profile_residence.sql`
- `??` `tests/database/native-registration.test.ts`

### 장부와 거래 검토·관계·분류 화면 · 27개

- ` M` `apps/mobile/src/ledger/manual-workspace.test.ts`
- ` M` `apps/mobile/src/ledger/manual-workspace.ts`
- ` M` `apps/mobile/src/ui/classification-rule-fields.tsx`
- ` M` `apps/mobile/src/ui/classification-rules-screen.tsx`
- ` M` `apps/mobile/src/ui/ledger-flow.tsx`
- ` M` `apps/mobile/src/ui/ledger-management-menu.tsx`
- ` M` `apps/mobile/src/ui/ledger-presentation.ts`
- ` M` `apps/mobile/src/ui/ledger-relations-delete-screen.tsx`
- ` M` `apps/mobile/src/ui/ledger-relations-edit-screen.tsx`
- ` M` `apps/mobile/src/ui/ledger-relations-picker.tsx`
- ` M` `apps/mobile/src/ui/ledger-relations-screen.tsx`
- ` M` `apps/mobile/src/ui/ledger-review-loading.test.ts`
- ` M` `apps/mobile/src/ui/ledger-screen.tsx`
- ` M` `apps/mobile/src/ui/ledger-summary-screen.tsx`
- ` M` `apps/mobile/src/ui/manual-entry-fields.tsx`
- ` M` `apps/mobile/src/ui/manual-entry-screen.tsx`
- ` M` `apps/mobile/src/ui/opening-baselines-screen.tsx`
- ` M` `apps/mobile/src/ui/reference-editor.tsx`
- ` M` `apps/mobile/src/ui/reference-management-screen.tsx`
- ` M` `apps/mobile/src/ui/review-transaction-picker.tsx`
- ` M` `apps/mobile/src/ui/transaction-edit-screen.test.ts`
- ` M` `apps/mobile/src/ui/transaction-edit-screen.tsx`
- ` M` `apps/mobile/src/ui/transaction-filter-screen.tsx`
- ` M` `apps/mobile/src/ui/transaction-review-filter.tsx`
- ` M` `apps/mobile/src/ui/transaction-time-review-screen.tsx`
- ` M` `tests/database/opening-summary-api.test.ts`
- ` M` `tests/database/transaction-time-api.test.ts`

### 홈·달력·분석·준비된 탭 · 40개

- `??` `apps/mobile/src/ledger/dashboard-analysis-model.test.ts`
- `??` `apps/mobile/src/ledger/dashboard-analysis-model.ts`
- `??` `apps/mobile/src/ledger/prepared-tab-store.test.ts`
- `??` `apps/mobile/src/ledger/prepared-tab-store.ts`
- `??` `apps/mobile/src/ledger/register-day-summary.test.ts`
- `??` `apps/mobile/src/ledger/register-view.test.ts`
- `??` `apps/mobile/src/ledger/register-view.ts`
- `??` `apps/mobile/src/ui/benefits-notice.tsx`
- `??` `apps/mobile/src/ui/benefits-rotation.test.ts`
- `??` `apps/mobile/src/ui/benefits-rotation.tsx`
- `??` `apps/mobile/src/ui/dashboard-analysis-detail.tsx`
- `??` `apps/mobile/src/ui/dashboard-analysis-period-selector.tsx`
- `??` `apps/mobile/src/ui/dashboard-analysis-pie.test.ts`
- `??` `apps/mobile/src/ui/dashboard-analysis-pie.tsx`
- `??` `apps/mobile/src/ui/dashboard-analysis.test.ts`
- `??` `apps/mobile/src/ui/dashboard-analysis.tsx`
- `??` `apps/mobile/src/ui/dashboard-home-model.test.ts`
- `??` `apps/mobile/src/ui/dashboard-home-model.ts`
- `??` `apps/mobile/src/ui/dashboard-home.test.ts`
- `??` `apps/mobile/src/ui/dashboard-home.tsx`
- `??` `apps/mobile/src/ui/dashboard-line-plot.tsx`
- `??` `apps/mobile/src/ui/dashboard-month-bars.tsx`
- `??` `apps/mobile/src/ui/dashboard-navigation.tsx`
- `??` `apps/mobile/src/ui/dashboard-panels.tsx`
- `??` `apps/mobile/src/ui/dashboard-pie-dimensions.ts`
- `??` `apps/mobile/src/ui/dashboard-pie-palette.test.ts`
- `??` `apps/mobile/src/ui/dashboard-pie-palette.ts`
- `??` `apps/mobile/src/ui/dashboard-profile.test.ts`
- `??` `apps/mobile/src/ui/dashboard-profile.tsx`
- `??` `apps/mobile/src/ui/register-calendar.test.ts`
- `??` `apps/mobile/src/ui/register-controls.tsx`
- `??` `apps/mobile/src/ui/register-day-sheet.tsx`
- `??` `apps/mobile/src/ui/register-day-totals.ts`
- `??` `apps/mobile/src/ui/register-integrated-list.test.ts`
- `??` `apps/mobile/src/ui/register-readiness.ts`
- `??` `apps/mobile/src/ui/tab-loading-fallback.tsx`
- `??` `apps/mobile/src/ui/use-prepared-tab.ts`
- `??` `docs/superpowers/plans/2026-12-04-analysis-slice-selection.md`
- `??` `docs/superpowers/plans/2026-12-04-native-tab-readiness.md`
- `??` `docs/superpowers/specs/2026-12-04-native-tab-readiness-design.md`

### 알림 파서·결제수단·백그라운드·중복 · 44개

- ` M` `apps/api/src/notification-transactions/notification-matching.ts`
- ` M` `apps/api/src/notification-transactions/notification-transactions.controller.ts`
- ` M` `apps/api/src/notification-transactions/notification-transactions.repository.ts`
- ` M` `apps/api/src/notification-transactions/synthetic-policy.test.ts`
- ` M` `apps/api/src/notification-transactions/synthetic-policy.ts`
- ` M` `apps/api/test-fixtures/notification-http.ts`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/BackgroundCaptureSession.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/BackgroundHttpsTransport.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/BackgroundNotificationEngine.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/CaptureEvent.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/CashNotificationParser.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/FinancialNotificationParser.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/NotificationAccessService.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/NotificationSourceParser.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/test/kotlin/BackgroundCaptureTest.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/test/kotlin/BackgroundTransportTest.kt`
- ` M` `apps/mobile/modules/notification-access/android/src/test/kotlin/FinancialFormatsTest.kt`
- ` M` `apps/mobile/src/collector/android-capture.test.ts`
- ` M` `apps/mobile/src/collector/android-capture.ts`
- ` M` `apps/mobile/src/collector/background-runtime.test.ts`
- ` M` `apps/mobile/src/collector/background-runtime.ts`
- ` M` `apps/mobile/src/collector/capture-disclosure.test.ts`
- ` M` `apps/mobile/src/collector/capture-disclosure.ts`
- ` M` `apps/mobile/src/collector/notification-delivery.test.ts`
- ` M` `apps/mobile/src/collector/notification-delivery.ts`
- ` M` `apps/mobile/src/ui/collection-runtime-panel.tsx`
- ` M` `apps/mobile/src/ui/collector-screen.tsx`
- ` M` `apps/mobile/src/ui/collector-toast.tsx`
- ` M` `apps/mobile/src/ui/notification-access-guide.tsx`
- ` M` `apps/mobile/src/ui/notification-access-panel.tsx`
- ` M` `apps/mobile/src/ui/notification-reviews-screen.tsx`
- ` M` `apps/mobile/src/ui/source-mappings-screen.tsx`
- ` M` `packages/contracts/src/notification-ingestion.test.ts`
- ` M` `packages/contracts/src/notification-ingestion.ts`
- ` M` `packages/database/src/schema/notification-receipts.ts`
- ` M` `tests/database/notification-http-chain.test.ts`
- ` M` `tests/database/notification-ingestion-api.test.ts`
- ` M` `tests/database/notification-ingestion.test.ts`
- ` M` `tests/database/support/notification-consent-fixtures.ts`
- `??` `apps/mobile/modules/notification-access/android/src/test/kotlin/TossPaymentReplay.kt`
- `??` `apps/mobile/src/ui/access-consent-dialog.test.ts`
- `??` `apps/mobile/src/ui/access-consent-dialog.tsx`
- `??` `supabase/migrations/20261214011500_notification_payment_instrument.sql`
- `??` `tests/database/notification-duplicate-scenarios.test.ts`

### 카드 결제 알림·실행 검수기 · 12개

- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/CardReminders.kt`
- ` M` `apps/mobile/src/reminders/bill-actions.test.ts`
- ` M` `apps/mobile/src/reminders/bill-actions.ts`
- ` M` `apps/mobile/src/ui/bill-detail-screen.tsx`
- ` M` `apps/mobile/src/ui/bill-settings-panel.tsx`
- `AM` `apps/mobile/tooling/reminder-probe/check-scenario-launch.ps1`
- ` M` `apps/mobile/tooling/reminder-probe/probe.gradle`
- ` M` `apps/mobile/tooling/reminder-probe/scenario/AndroidManifest.xml`
- `A ` `apps/mobile/tooling/reminder-probe/scenario/java/BillActivity.kt`
- ` M` `apps/mobile/tooling/reminder-probe/scenario/java/BillScenario.java`
- ` M` `docs/status/2026-11-23-card-payment-reminders-validation.ko.md`
- `??` `apps/mobile/tooling/scenario-launch.test.cjs`

### 은행 제한 파일럿·시험 문서 · 22개

- ` M` `apps/mobile/tooling/build-android-synthetic.ps1`
- ` M` `apps/mobile/tooling/kb-pilot-apk.test.cjs`
- ` M` `apps/mobile/tooling/kb-pilot/AndroidManifest.xml`
- ` M` `apps/mobile/tooling/kb-pilot/inspect.cjs`
- ` M` `apps/mobile/tooling/post-synthetic-notification.ps1`
- ` M` `apps/mobile/tooling/test-notification-native.ps1`
- ` M` `docs/superpowers/plans/2026-11-25-kb-first-live-pilot.md`
- ` M` `scripts/kb-pilot/local/compose.yaml`
- ` M` `scripts/kb-pilot/local/rehearse.mjs`
- ` M` `scripts/kb-pilot/verify-window.mjs`
- ` M` `scripts/kb-pilot/window.sql`
- `??` `apps/mobile/modules/notification-access/android/src/test/kotlin/KbDisplayAcceptance.kt`
- `??` `docs/status/2026-11-27-kb-display-acceptance.ko.md`
- `??` `docs/status/2026-11-28-kb-counterparty.ko.md`
- `??` `docs/superpowers/plans/2026-12-11-android-bank-pilot.md`
- `??` `scripts/kb-pilot/local/bank-pilot-mode.test.mjs`
- `??` `scripts/kb-pilot/local/bank-pilot.mjs`
- `??` `scripts/kb-pilot/local/ingress.cfg`
- `??` `scripts/kb-pilot/local/mobile-smoke-bff.cjs`
- `??` `scripts/kb-pilot/local/prepare-device.cjs`
- `??` `scripts/kb-pilot/local/prepare-device.test.cjs`
- ` M` `docs/guides/kb-pilot.ko.md`

### 합성 AI 검수 도구·다이어그램 · 29개

- ` M` `apps/mobile/src/collector/notification-graph.ts`
- ` M` `docs/superpowers/specs/2026-11-26-langgraph-blind-notification-evaluation-design.md`
- `??` `apps/mobile/tooling/ai-probe/.gitignore`
- `??` `apps/mobile/tooling/ai-probe/README.ko.md`
- `??` `apps/mobile/tooling/ai-probe/browser.ts`
- `??` `apps/mobile/tooling/ai-probe/build.gradle`
- `??` `apps/mobile/tooling/ai-probe/bundle.cjs`
- `??` `apps/mobile/tooling/ai-probe/gradle.properties`
- `??` `apps/mobile/tooling/ai-probe/settings.gradle`
- `??` `apps/mobile/tooling/ai-probe/src/main/AndroidManifest.xml`
- `??` `apps/mobile/tooling/ai-probe/src/main/java/com/accountbook/syntheticprobe/ProbeActivity.java`
- `??` `apps/mobile/tooling/ai-probe/src/main/java/com/accountbook/syntheticprobe/ProbeFeedback.java`
- `??` `apps/mobile/tooling/ai-probe/src/main/java/com/accountbook/syntheticprobe/ProbeGate.java`
- `??` `apps/mobile/tooling/ai-probe/src/main/java/com/accountbook/syntheticprobe/ProbeJob.java`
- `??` `apps/mobile/tooling/ai-probe/src/main/java/com/accountbook/syntheticprobe/ProbeReport.java`
- `??` `apps/mobile/tooling/ai-probe/tests/ProbeFeedbackTest.java`
- `??` `apps/mobile/tooling/ai-probe/tests/ProbeGateTest.java`
- `??` `apps/mobile/tooling/ai-probe/tests/ProbeReportTest.java`
- `??` `apps/mobile/tooling/ai-probe/tests/browser-bundle.test.cjs`
- `??` `diagrams/android-local-notification-graph.excalidraw`
- `??` `diagrams/android-local-notification-graph.mmd`
- `??` `diagrams/android-local-notification-graph.png`
- `??` `diagrams/android-local-notification-graph.svg`
- `??` `diagrams/notification-learning-langgraph.excalidraw`
- `??` `diagrams/notification-learning-langgraph.mmd`
- `??` `diagrams/notification-learning-langgraph.png`
- `??` `diagrams/notification-learning-langgraph.svg`
- `??` `docs/superpowers/plans/2026-11-26-android-local-notification-graph.md`
- `??` `docs/superpowers/specs/2026-11-26-android-local-notification-graph-design.md`

### 공통 연결부·잠금파일·통합 테스트 · 26개

- ` M` `apps/mobile/app.json`
- ` M` `apps/mobile/app/index.tsx`
- ` M` `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/NotificationAccessModule.kt`
- ` M` `apps/mobile/package.json`
- ` M` `apps/mobile/src/api/native-client.ts`
- ` M` `apps/mobile/src/api/native-ledger-client.test.ts`
- ` M` `apps/mobile/src/ui/form-controls.tsx`
- ` M` `apps/mobile/src/ui/multi-choice-field.tsx`
- ` M` `apps/web/src/server/container.ts`
- ` M` `apps/web/src/server/core/core-controller.test.ts`
- ` M` `apps/web/src/server/core/core-controller.ts`
- ` M` `apps/web/src/server/core/native-core-controller.test.ts`
- ` M` `apps/web/src/server/core/operations.ts`
- ` M` `docs/status/2026-11-25-release-gates.ko.md`
- ` M` `packages/contracts/src/index.ts`
- ` M` `pnpm-lock.yaml`
- ` M` `scripts/workspace-policy.test.mjs`
- ` M` `supabase/migrations/README.md`
- ` M` `tests/database/core-api.test.ts`
- ` M` `tests/database/support/core-database.ts`
- ` M` `tests/database/tsconfig.chain.json`
- ` M` `tests/database/tsconfig.json`
- ` M` `tests/e2e/core/setup.ts`
- ` M` `tests/e2e/device/run.ts`
- ` M` `tests/e2e/playwright-environment.test.ts`
- ` M` `tests/e2e/playwright-environment.ts`

### 운영 규칙·PM 기록 · 10개

- ` M` `apps/web/AGENTS.md`
- ` M` `docs/guides/change-workflow.ko.md`
- `??` `.codex/agents/account_book_backend.toml`
- `??` `.codex/agents/account_book_design.toml`
- `??` `.codex/agents/account_book_frontend.toml`
- `??` `.codex/agents/account_book_pm.toml`
- `??` `.codex/agents/account_book_security.toml`
- `??` `.codex/agents/account_book_strategy.toml`
- `??` `AGENTS.md`
- `??` `docs/status/account-book-pm.ko.md`

### 생성·빈 파일 제외 · 2개

- ` M` `apps/web/next-env.d.ts`
- `??` `[options]`
