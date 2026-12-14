# 4–8 기능 묶음 출시 준비 점검

2026-11-11 · 상태: **출시 승인 전, 운영 적용 미실행**

이 문서는 [구현 계획 Task 8](../superpowers/plans/2026-11-11-ledger-completion-4-8.md)의 보조 체크리스트다. 저장소 소스·설정 예시·로컬 생성 Android 설정을 읽어 준비 범위를 정리했다. 실제 환경 파일, 키, 운영 DB, 제공자 콘솔은 읽지 않았다. 배포, DB 적용, 키 생성, 외부 요청, Git 원격 변경·push도 하지 않았다.

코드가 있다는 사실과 해당 코드가 운영에서 검증됐다는 사실은 다르다. 이 문서는 새 코드에 대한 정식 보안 리뷰나 출시 승인서가 아니다. 기능 묶음의 최종 검사·독립 리뷰 결과는 별도로 기록하고, 아래 항목은 그 증거가 모일 때까지 완료로 표시하지 않는다.

## 1. 먼저 알아둘 현재 경계

| 구분 | 소스에서 확인한 상태 | 출시 전에 추가로 필요한 것 |
| --- | --- | --- |
| DB | 이 문서 작성 시 SQL migration 37개, 최신 3개는 관계/휴지통·시작 잔액·native 진입 흐름 | 대상 이력 대조, 전체 순서 적용 및 기존 DB 업그레이드 시험, 권한·복구 증거 |
| 웹/API | 운영 fake 인증 거부, BFF/API 키·DB 역할 분리 코드 | 실제 배포 설정과 최소 권한 로그인·TLS·회전·차단 훈련 |
| Android | 개발 앱 `com.accountbook.dev`, scheme `account-book-dev` | 운영 앱 identity, 서명 주체, 재현 가능한 release 설정과 산출물 검사 |
| 모바일 신규 인증 | 가입/복구/소셜 복귀 코드. `NODE_ENV=production`에서는 신규 진입 비활성 | 운영 return identity 구현 후 실제 메일·제공자·앱 복귀 시험 |
| 거래 삭제 | 30일 이내 복원할 수 있는 soft delete | 만료 데이터 영구 삭제·탈퇴·백업 삭제 정책 및 구현·운영 증거 |
| CI | 저장소 검증, 인증 coverage, DB 시험, 기본 인증 Playwright, 의존성 감사 정의 | core/bank E2E 별도 실행, Android release 검증, 현재 변경 SHA의 실행 증거 |

새 localhost PostgreSQL `5432`, TLS, Android SDK 준비는 메인 작업에서 복구·검증 중이다. 과거 문서의 “도구 없음”은 현재 장애의 증거가 아니다. 준비됐다는 보고만으로 DB/실기기 검사가 통과했다고도 기록하지 않는다.

## 2. DB migration과 역할 권한

### 적용 순서를 확인하는 방법

처음부터 설치하는 DB에는 [migrations 디렉터리](../../supabase/migrations/)의 SQL을 파일명 오름차순으로 검토한다. 이미 운영 중인 DB에는 **실제 이력에서 빠진 후속 파일만** 승인된 실행기로 적용한다. 현재 디렉터리 목록만 보고 운영에 전부 다시 실행하면 안 된다.

읽기 전용으로 목록을 확인하는 PowerShell 명령이다. DB에 연결하지 않는다.

```powershell
Get-ChildItem -LiteralPath supabase/migrations -Filter '*.sql' -Name | Sort-Object
```

현재 순서는 다음과 같다. 배포 후보를 고정한 뒤 목록과 각 파일 SHA-256을 다시 기록한다.

```text
202607200001_security_auth_foundation.sql
202607200002_server_pkce_transactions.sql
202607200003_user_security_state.sql
202607230001_delegated_jwt_replay.sql
202609280001_bank_connection_storage.sql
202609280002_bank_connection_access.sql
202609290001_identity_storage.sql
202609290002_identity_access.sql
202609290003_ledger_storage.sql
202609290004_ledger_integrity.sql
202609290005_ledger_access.sql
202609300001_readable_schema_names.sql
202610010001_auth_account_lookup.sql
202610010002_oauth_signup_intent.sql
202610010003_bank_request_intake.sql
202610010004_bank_request_exchange.sql
202610010005_bank_request_end.sql
202610020001_bank_request_limits.sql
202610020002_bank_request_cleanup.sql
20261015165313_ledger_unassigned_counterparty.sql
20261016040532_native_session_channel.sql
20261016044255_native_auth_rate_limits.sql
20261016053724_collector_lease.sql
20261016074408_ledger_time_storage.sql
20261016082800_ledger_time_cursor_index.sql
20261021050645_notification_consent.sql
20261102011955_notification_receipts.sql
20261102074640_notification_storage_consent.sql
20261103235358_ledger_category_hierarchy.sql
20261104000045_notification_source_mappings.sql
20261104000217_notification_mapping_consent.sql
20261104001254_notification_duplicate_review.sql
20261104003036_optional_classification_rules.sql
20261104054904_notification_background_consent.sql
20261111061656_ledger_relationships.sql
20261111061657_account_opening_baselines.sql
20261111061658_native_entry_flows.sql
```

최신 세 파일의 주의점:

| 파일 | 변화·운영 검토 지점 |
| --- | --- |
| [ledger_relationships](../../supabase/migrations/20261111061656_ledger_relationships.sql) | 이체 연결, 구매 묶음, 환불 배분, 휴지통 배치/항목 6개 테이블과 지연 제약 trigger. 기존 삭제된 일반 수입·지출마다 복원 기록을 채우므로 기존 행 수·실행 시간·잠금 영향을 격리 DB에서 확인한다. 원래 삭제 시각을 보존하므로 적용일로부터 30일이 다시 시작되지 않는다. |
| [account_opening_baselines](../../supabase/migrations/20261111061657_account_opening_baselines.sql) | 별도 기준 잔액 테이블. 원장 거래를 만들지 않는다. 미설정 `null`과 `0`은 다르다. 기존 opening 거래와 새 기준 잔액의 중복 반영을 API/UI까지 시험한다. |
| [native_entry_flows](../../supabase/migrations/20261111061658_native_entry_flows.sql) | BFF 전용 임시 인증 흐름 테이블. 만료·일회용 소비·암호화 payload 저장을 실제 BFF DB 역할로 시험한다. |

### 권한을 어떻게 확인할 것인가

RLS는 “로그인한 사용자 자신의 행만 허용하는 DB 규칙”이다. GRANT는 “어떤 역할이 어떤 테이블/열/함수를 사용할 수 있는지”다. 둘 중 하나만 확인해서는 안 된다.

- `app_api`: 로그인 가능한 API 전용 역할. superuser·BYPASSRLS·불필요한 역할 상속/멤버십을 허용하지 않는다. 금융 접근은 요청 transaction 안의 `app.user_id`와 활성 사용자 조건에 묶인다.
- `app_session_bff`: migration에서 생성하는 NOLOGIN 권한 역할. 실제 BFF 로그인 자격과 연결 방식을 별도로 검토하며 API 자격·migration owner를 재사용하지 않는다. `NOINHERIT` 역할 이름만 확인하지 말고 실제 로그인에서 유효한 권한을 검사한다.
- migration 실행자: 앱 실행 역할과 분리한다. owner 권한을 앱에 주어 권한 오류를 해결하지 않는다. 테스트 fixture의 관리 권한/BYPASSRLS 설정을 운영 런타임에 복사하지 않는다.
- `PUBLIC`, `anon`, `authenticated`, `service_role`: 새 금융 테이블과 native 흐름에 직접 접근할 권한을 추가하지 않는다. 기존 schema/default privileges와 함수 EXECUTE도 함께 확인한다.

최신 migration의 기대 권한은 다음과 같다.

| 대상 | `app_api` | `app_session_bff` |
| --- | --- | --- |
| 관계·휴지통 6개 테이블 | SELECT 및 파일에 열거된 INSERT/UPDATE 열. 구매 member/refund allocation에는 관계 편집용 DELETE가 있음. 휴지통/원장 전체 purge 권한과 다름 | 접근 없음 |
| `finance.account_opening_baselines` | SELECT, 지정 열 INSERT/UPDATE. 삭제 권한 없음 | 접근 없음 |
| `app_private.native_entry_flows` | 접근 없음 | SELECT/INSERT/UPDATE/DELETE, 강제 RLS의 BFF 전용 정책 |
| 관계 검증 함수 3개 | 필요한 EXECUTE만 허용 | 접근 없음 |

새 금융/흐름 테이블은 ENABLE 및 FORCE RLS를 설정한다. 이는 source의 의도이며 실제 hosted DB에 적용됐다는 확인은 아니다.

### 실제 적용 전후 순서 — 지금 실행한 작업이 아님

1. 운영자가 대상 프로젝트·DB·region·이관 책임자·변경 시간을 선택한다. 변경 SHA/SQL 해시를 고정한다.
2. 별도 승인 후 운영 이력을 읽기 전용으로 대조한다. 중간 누락·기존 파일 변경·권한 drift가 있으면 적용을 멈추고 원인을 정한다.
3. 폐기용 DB에서 전체 신규 설치와 이전 버전에서의 업그레이드를 각각 시험한다. [DB 시험](../../tests/database/)의 사용자 A/B 격리, 제약, CAS, 관계 복원, 시작 잔액 및 native 흐름 시험을 포함한다.
4. 암호화 백업을 만들었다는 표시가 아니라 **격리 환경에 복원한 결과**를 남긴다. 허용 중단 시간과 허용 데이터 손실 범위, 담당자도 정한다.
5. 승인된 migration 전용 실행기로 적용하고 각 파일의 성공/실패·소요 시간만 기록한다. 실패 후 임의 재실행·기존 migration 수정·DROP으로 우회하지 않는다. forward fix 또는 복구를 승인받는다.
6. 역할/열 권한·함수·RLS·인덱스·제약과 사용자 격리를 재확인한 뒤 합성 계정으로 기능 smoke를 수행한다. 문제 시 traffic 차단 기준을 적용한다.

기존 [core-migration 도구](../../scripts/local-auth/core-migration.mjs)는 2026-09-29 초기 5개 파일의 고정 해시와 초기 상태를 검사한다. 최신 전체 migration runner가 아니다. [prepare-auth-e2e](../../tests/database/prepare-auth-e2e.ts)는 고정 loopback 테스트 DB에서 schema/역할을 재생성하는 **파괴적 테스트 준비기**이며 운영에 사용하면 안 된다. [core DB fixture](../../tests/database/support/core-database.ts)도 도메인별 부분 체인이다. 단일 “37개 전체 운영 이관 통과” 증거로 취급하지 않는다. 과거 [인증 운영 가이드](../guides/backend-auth-operations.ko.md)의 당시 파일/테이블 수를 최신 적용 목록으로 복사하지 않는다.

## 3. 운영 환경변수 준비

추적되는 env 예시는 [모바일 `.env.example`](../../apps/mobile/.env.example) 하나다. 서버 항목은 [인증 환경 가이드](../guides/auth-environment.md), [BFF 구성 코드](../../apps/web/src/server/container.ts), [API 검증 코드](../../apps/api/src/environment.ts)를 대조했다. 아래는 이름·형식 목록이지 실제 값을 넣은 배포 파일이 아니다.

| 실행 위치 | 필수 또는 명시할 설정 | 주의점 |
| --- | --- | --- |
| BFF | `NODE_ENV=production`, `APP_ORIGIN`, `AUTH_ADAPTER_MODE=supabase` | canonical HTTPS origin. fake/loopback 예외는 운영에 가져가지 않음 |
| BFF | `DATABASE_URL`, `API_INTERNAL_URL` | BFF 최소 권한 DB 로그인, root-only HTTPS API origin. 앱용 DB와 migration URL 구분 |
| BFF | `AUTH_TOKEN_KEY_ID`, `AUTH_TOKEN_KEY`, `AUTH_CSRF_HMAC_KEY` | 토큰 암호화와 CSRF는 각각 별도 32-byte canonical base64url 키. 값/해시는 보고서에 넣지 않음 |
| BFF | `BFF_JWT_KEY_ID`, `BFF_JWT_PRIVATE_KEY` | P-256 PKCS8 DER base64url 개인키. API/모바일로 전달하지 않음 |
| BFF | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | 현재 코드에서는 server-only. provider origin·redirect 등록 별도 확인 |
| BFF | `AUTH_ENABLED_PROVIDERS` | 선택 설정, 기본 `[]`. 활성화할 공급자만 JSON 배열로 명시. 활성화≠실제 로그인 성공 |
| BFF | `AUTH_TOKEN_PREVIOUS_KEYS` | 회전 시에만 이전 복호화 keyring. 현재 ID 중복 금지. 폐기 시점 승인 필요 |
| API | `API_DATABASE_URL` | 전용 `app_api` 자격. 비-loopback은 허용 SSL 모드 필요. hosted role/pooler 실제 확인 |
| API | `BFF_AUTH_DISABLED` | 정확히 `true`/`false` 필요. 독립 차단 스위치; 해제/재차단 담당자 지정 |
| API | `BFF_JWT_ACCEPTED_KIDS`, `BFF_JWT_PUBLIC_KEYS` | 1–3개 static kid, 대응 P-256 SPKI DER 공개키. BFF의 현재 kid가 포함되어야 함 |
| API | `API_HOST`, `API_PORT` | 기본 `127.0.0.1:3001`. 운영 private network 요구에 맞춰 명시 |
| Android | `EXPO_PUBLIC_API_ORIGIN` | 앱에 공개되는 HTTPS BFF origin. `/api` 경로·DB URL·provider secret·개인키를 넣지 않음 |

현재 BFF 코드는 `DATABASE_URL`을 읽는다. 설계 이름 `BFF_DATABASE_URL`만 대시보드에 넣으면 동작하지 않는다. 운영자는 승인된 임시 매핑을 문서화하거나 별도 코드 변경을 검토해야 한다. 형식 validator의 성공이 실제 DB role/TLS 검증을 대신하지 않는다.

`AUTH_FAKE_PROVIDER_URL`, `BANK_E2E`, `TEST_DATABASE_*` 등 테스트 설정을 운영으로 복사하지 않는다. 현재 은행 연결의 실공급자 wiring은 별도 준비 사항이며 `BANK_E2E=true`로 운영 활성화를 대신할 수 없다. 새 native 진입은 [container](../../apps/web/src/server/container.ts)에서 production일 때 비활성이다. 운영 return identity를 결정한 뒤 구현·시험해야 하며 환경변수 한 개로 우회하지 않는다.

운영자가 할 일:

1. BFF/API/Android/migration별 설정 소유자를 정한다. 실제 secret은 승인된 비밀 저장소나 플랫폼 암호화 설정에만 입력한다.
2. BFF 개인키와 API 공개키 대응, DB 역할 분리, HTTPS origin/callback을 값이 노출되지 않는 방식으로 확인한다.
3. 새 키 배포 → 합성 smoke → 이전 키 폐기의 회전/rollback 절차를 시험한다. 미소비 인증 흐름도 암호화 키 보유 기간 검토에 포함한다.
4. 결과에는 설정 이름별 PASS/FAIL/미확인과 담당자·검증 시각만 남긴다. `env`/`printenv`, 실제 URL/토큰 덤프, 인증 화면 네트워크 원문 첨부는 하지 않는다.

## 4. Android 개발 빌드와 출시 빌드

### 지금 확인한 설정

- 추적되는 [app.json](../../apps/mobile/app.json)은 이름 `Account Book Dev`, package `com.accountbook.dev`, scheme `account-book-dev`, version `0.1.0`, `allowBackup: false`다. SecureStore backup 플러그인도 켜져 있다.
- `apps/mobile/android/`는 [.gitignore](../../.gitignore)에 포함된 **로컬 생성물**이다. 이번에 읽은 생성 `app/build.gradle`은 release도 debug signing을 사용하고 minify/shrink는 기본 false다. 이는 그 로컬 생성물의 상태이지 최종 출시 artifact의 증거가 아니다. 이 파일을 손으로 바꾸는 것만으로 재현 가능한 출시 설정이 되지 않는다.
- 생성 debug manifest는 cleartext를 허용한다. [로컬 CA 도구](../../apps/mobile/tooling/apply-debug-trust.cjs)는 debug source set에만 localhost 테스트 신뢰 설정을 넣는다. 운영 artifact에 debug 설정·테스트 CA·localhost 예외가 섞이지 않았는지 merged manifest와 resources를 확인해야 한다.
- [native 모듈 Gradle](../../apps/mobile/modules/notification-access/android/build.gradle)의 synthetic/background/live 플래그 기본값은 false다. debug에서만 opt-in을 적용하고 live는 background를 필요로 하며 synthetic과 동시 활성화를 거부한다. release는 synthetic false, background/live는 기본 false를 유지한다. 수집 origin도 현재 개발용 `https://localhost:3000`이다. 따라서 일반 release 산출만으로 운영 자동 수집이 켜지는 구조가 아니다.
- [합성 APK 도구](../../apps/mobile/tooling/build-android-synthetic.ps1)는 짧은 ASCII 경로의 폐기용 snapshot, 고정 의존성, tracked source 일치를 요구하며 `assembleDebug`로 arm64 합성 APK를 만든다. 공개용 release 빌드 도구가 아니다. 미추적 신규 소스가 있으면 실패할 수 있으므로 guard를 끄지 않고 메인 작업자와 소스 manifest를 조정한다.

### 출시 후보가 생긴 뒤 검증할 순서

1. 운영 package/applicationId, 앱 이름, versionCode 정책, return URI 또는 검증된 app link/domain을 확정한다. 개발앱과 동시에 설치되는지도 확인한다.
2. 서명키 소유자·보관/복구·교체 책임, 배포 채널과 upload/app-signing 절차를 선택한다. 키/비밀번호는 저장소·보고서·앱 설정에 넣지 않는다. 이 문서 작성에서는 키를 생성하지 않았다.
3. Expo 재생성 뒤에도 유지되는 release 설정을 구현한다. debug signing·개발 도구·network inspector·test CA가 없어야 하며 release `debuggable=false`와 cleartext 정책을 최종 artifact에서 확인한다.
4. R8 minify/resource shrink 정책을 명시하고 난독화 후 native 모듈·SecureStore·로그인 복귀·알림 파서를 시험한다. keep rule과 mapping 보관 위치를 정한다. 난독화는 비밀 저장/권한 통제의 대체물이 아니다.
5. merged manifest/backup XML을 확인하고 OS 백업·기기 이전·재설치 복원을 합성 계정으로 시험한다. `allowBackup=false` 소스 한 줄만으로 모든 OS/제조사 이전 동작을 검증했다고 하지 않는다. 세션, PKCE proof, 금융 자료가 의도치 않게 되살아나면 출시를 막는다.
6. 서명 인증서 fingerprint, package/version, artifact SHA-256과 원본 SHA를 기록한다. Metro/USB 없이 cold start, 앱/OS 재시작, foreground/background 복귀, 로그아웃/철회, 중복/늦은 callback, 접근성을 시험한다.
7. 합성 알림 시험과 실금융 알림 시험은 별도 승인·증거다. OS 알림 접근 권한은 사용자가 직접 설정한다. 합성 성공을 모든 금융앱 지원으로 표시하지 않는다.

`pnpm --filter @account-book/mobile build`는 [package script](../../apps/mobile/package.json)상 Expo Android JS export다. APK/AAB 생성, 운영 서명, 설치, Play Store 심사 성공이 아니다. 기존 [실기기 안내](../guides/android-device-testing.ko.md)와 [native 진입 출시 게이트](2026-11-11-native-entry.ko.md)를 함께 따른다.

## 5. 삭제·30일 복원·purge·백업의 차이

| 동작 | 현재 확인한 의미 | 아직 필요한 출시 결정/검증 |
| --- | --- | --- |
| 거래 삭제 | 원장과 연결 관계에 삭제 시각을 기록하고 휴지통 batch로 묶음 | 사용자에게 삭제 범위·원자적 묶음 복원·충돌을 정확히 설명 |
| 30일 복원 | DB 현재 시각이 `deleted_at + interval '30 days'`보다 **작을 때만** 허용. 정확히 경계에 도달하면 불가 | 경계/사용자 격리/부분 복원 금지 실제 DB 시험 |
| 30일 경과 | 복원 목록/요청에서 제외됨 | 물리 삭제 완료를 의미하지 않음. 거래 purge worker·일정·실패 감시 필요 |
| 회원 탈퇴 | 기존 schema의 `deleted_at`은 표시이며 금융/인증/파일 전체 삭제 완료 아님 | 세션 폐기→Auth/원장/파일 처리→클라이언트 정리의 구현·처리기한·운영 책임 |
| 백업 | 운영 DB와 별도 보존/복구 영역 | 보존기간·암호화·접근권한·삭제 지연 고지·복원 시 삭제 재적용 정책 |

근거: [trash 명령](../../apps/api/src/ledger-relations/trash-commands.ts), [관계 migration](../../supabase/migrations/20261111061656_ledger_relationships.sql), [개인정보 수명주기 설계](../security/security-architecture.md). 읽은 앱/SQL/운영 script에는 만료 거래 전체를 영구 삭제하는 작업과 전체 탈퇴 처리 완료 증거가 없다. “30일 뒤 모든 서버·백업 자료가 자동 삭제된다”는 문구를 사용하면 안 된다.

다음 정리 기능은 개인정보 전체 purge와 다르다.

- [JWT replay migration](../../supabase/migrations/202607230001_delegated_jwt_replay.sql)은 `pg_cron`이 사용 가능한 경우에만 확장을 준비하고 매분 replay 만료행 삭제 작업을 등록한다. 실제 job/성공 이력은 별도 조회 대상이다.
- [은행 요청 cleanup](../../supabase/migrations/202610020002_bank_request_cleanup.sql)은 만료 요청 상태/임시 코드/quota를 bounded batch로 정리한다. `app_bank_maintenance` NOLOGIN 역할만 실행 권한을 받으며 자동 schedule/login 자격은 설치하지 않는다. 연결/토큰/종료 이력을 모두 삭제하지 않는다.
- [native flow 저장소](../../apps/web/src/server/persistence/postgres-native-flow-repository.ts)는 새 흐름 삽입 때 만료행 최대 500개를 정리하고 성공적인 소비는 DELETE RETURNING으로 처리한다. 새 요청이 없는 기간의 삭제 시간 상한을 보장하는 정기 작업은 별도 필요하다.

운영 전에는 데이터 종류별로 보유 목적, 활성 보유기간, 삭제 요청 처리기한, 복원 가능기간, purge 주기, 백업 최대 잔존기간, 장애 시 담당자를 결정한다. 로그·감사 기록은 금융 본문과 구분한다. 백업 복원 시 이미 삭제된 사용자가 재활성화되지 않는 절차도 시험한다. 이 문서는 법률 검토가 아니며 실제 정책 문안/처리 지역/위탁 내용은 담당자가 별도 승인해야 한다.

## 6. CI와 preflight가 현재 보장하는 범위

[security-gate.yml](../../.github/workflows/security-gate.yml)은 다음을 정의한다. **정의가 있다는 설명이며 현재 로컬 변경에 새 원격 실행이 성공했다는 뜻이 아니다.**

| 단계 | 정의된 검사 | 하지 않는 일 |
| --- | --- | --- |
| `main-provenance` | main push의 병합 출처·변경 이력 검사 | 앱 기능/운영 설정 검사 |
| `pnpm verify` | lint → typecheck → legacy/workspace/E2E preflight test → build | DB test와 실제 브라우저 실행은 이 명령 자체에 없음 |
| auth coverage | 웹 인증 coverage 기준 | 전 기능/운영 보안 검토 대체 |
| `pnpm test:db` | pinned disposable PostgreSQL 17에서 DB test suite | hosted role/pooler, 실제 운영 업그레이드·백업 복원 |
| `prepare:e2e` + E2E `test` | 별도 인증 fixture 준비와 기본 auth UI/HTTP Playwright | core/bank 별도 config 실행 |
| `pnpm audit --prod --audit-level high` | 실행 시점 production 의존성 advisory 검사 | 코드/설정/실기기 보안 감사 |
| commit range gate | push/PR 이력의 정책·secret 검사 | 미추적 파일·운영 대시보드 전체 점검 |

현재 [E2E package scripts](../../tests/e2e/package.json)의 `test:core`, `test:bank`는 별도 명령이다. 새 PC parity와 native↔PC stale-version 회귀는 [core config](../../tests/e2e/core/playwright.config.ts)에 들어 있으며 기본 workflow 명령만으로 실행되지 않는다. 로컬 기능 묶음 검증과 향후 CI 확장 항목으로 남긴다.

`test:e2e-preflight`는 production fake 시작 거부, 자식 환경변수 분리, 테스트 설정/안전 응답/화면 경계/기기 lifecycle 등의 테스트다. 실제 배포 대상에 접속해 권한이나 인증서·서명 APK를 검증하는 운영 preflight가 아니다. [BFF startup script](../../apps/web/scripts/assert-auth-startup.mjs)도 production+fake 조합 거부이지 전체 환경변수/DB/정책 점검기가 아니다.

메인 작업자가 기능 묶음 뒤 실행할 명령 목록이다. 이 문서 작업에서는 실행하지 않았다.

```text
pnpm verify
pnpm --filter @account-book/web test:coverage
pnpm test:db
pnpm --filter @account-book/database-tests prepare:e2e
pnpm --filter @account-book/e2e test
pnpm --filter @account-book/e2e test:core
pnpm --filter @account-book/e2e test:bank
```

DB 관련 명령은 정확한 폐기용 localhost URL과 `TEST_DATABASE_DISPOSABLE=true`를 요구한다. 서로 역할/포트를 공유하므로 DB/브라우저 묶음을 병렬 실행하지 않는다. 원격 DB나 실제 서비스 자격으로 guard를 통과시키려 하지 않는다. `pnpm audit` 및 의존성/브라우저 설치는 외부 통신이므로 이번 읽기 전용 점검에서는 하지 않았고 별도 허용된 검증 단계에서 수행한다.

Kotlin 순수 로직 시험은 [test-notification-native.ps1](../../apps/mobile/tooling/test-notification-native.ps1), 합성 APK는 별도 도구다. 현재 GitHub workflow에는 서명 release APK/AAB 제작·실기기·스토어 제출 gate가 없다. `review` → `qa` → `cso` 결과도 이 문서로 대체하지 않는다. push 보류가 유지되는 동안 새 변경의 원격 CI는 미실행으로 기록한다.

## 7. 제안: 운영 릴리즈용 읽기 전용 CLI

**설계 제안만이며 새 CLI를 구현하거나 실행하지 않았다.** 기존 `--apply` 도구를 확장 실행하거나 이 이름의 명령이 이미 있다고 가정하지 않는다.

목표는 배포를 수행하는 것이 아니라 “무엇이 미확인인지”를 안전하게 출력하는 것이다.

- 기본 모드: 네트워크/DB 접근 없이 고정 SHA, SQL 목록/해시, 설정 이름/형식, tracked release 설정, CI에 포함된 시나리오를 검사한다. 런타임 env 검사는 명시적 opt-in에서만 프로세스 입력을 사용하고 `.env`를 자동 탐색하지 않는다.
- 별도 승인된 hosted 모드: 대상 alias·허용 호스트를 명시하고 최소 read-only 자격, `BEGIN READ ONLY`, query/lock timeout, 고정 catalog SELECT만 사용한다. migration 이력·role attributes/membership·GRANT·RLS·함수 owner/search_path·cron 메타데이터를 대조한다. 금융행/인증 payload/로그 원문은 읽지 않는다. backup은 자료 내용이 아닌 승인된 증거 ID·검증일만 참조한다.
- artifact 모드: 사용자가 지정한 APK/AAB와 공식 분석 도구로 package/version/서명 fingerprint/debuggable/backup/network 설정·테스트 resource 존재 여부를 읽는다. 기기 설치, 키 생성, 서명, build는 하지 않는다.
- 출력: 검사 ID별 PASS/FAIL/UNKNOWN/승인 필요, 비밀 없는 근거 경로, 검사 시각, SHA. DB URL, 사용자·기기 ID, 토큰, 환경값, 원시 예외를 출력하지 않는다.
- 종료 기준: FAIL뿐 아니라 필수 UNKNOWN도 출시 불가로 반환한다. `--fix`, `--apply`, schema 변경, secret 회전, migration/cron 호출, 외부 업로드는 제공하지 않는다.
- CLI 자체 시험: 불허 대상·SSL 오류·권한 부족·timeout·비밀이 포함된 예외·잘못된 artifact를 합성 fixture로 검사하고, 실패 시 원문을 출력하지 않는지 확인한다.

read-only DB 조회도 외부 시스템 접근이다. 운영 대상·읽기 권한 승인이 없으면 로컬 모드까지만 가능하다는 경계를 유지한다.

## 8. Task 8 출시 전 체크리스트 — 모두 미완료

### 구현자/운영자가 증거를 만들어야 하는 작업

- [ ] 배포 후보 SHA·37개 migration 목록/해시를 고정하고 전체 신규 설치/업그레이드·role/RLS·동시성 검사를 수행했다.
- [ ] 승인된 hosted 이력/권한과 대조하고 차이·실행 계획·rollback 기준을 검토했다.
- [ ] 기능 묶음 lint/typecheck/tests/build/DB/core·bank Playwright 및 가능한 Android 합성 시험 결과를 남겼다.
- [ ] 재현 가능한 release identity/서명 주입/난독화/backup·network 설정을 구현하고 최종 artifact를 검사했다.
- [ ] 운영 native entry identity와 실제 메일/소셜 callback·cold/warm 복귀를 구현·검증했다.
- [ ] 거래 purge·전체 탈퇴·만료 임시 인증 흐름 정리·백업 복원 후 삭제 재적용을 구현하고 감시·운영 절차를 시험했다.
- [ ] 독립 코드 리뷰, 기능 QA, 격리 보안 감사와 지적 수정 후 재검증을 완료했다.
- [ ] 현재 SHA의 검증 결과를 기록했다. push 미승인 동안 원격 CI를 미실행으로 유지했다.

### 사용자/서비스 소유자의 결정 또는 새 권한이 필요한 항목

이 항목을 선택하는 것만으로 위 구현·검증이 완료되지는 않는다. 반대로 아래 선택이 없어도 가능한 로컬 개발/합성 검증까지 모두 막힌 것으로 처리하지 않는다.

- [ ] 배포 대상: staging/production 프로젝트, 웹/API domain, DB/처리 region, 배포 채널과 운영 담당자를 지정한다. hosted **읽기 조회**와 **변경 적용** 승인은 분리한다.
- [ ] Android: 최종 package/앱 이름, return link/domain, 서명키 소유·보관·복구, 내부 배포 또는 스토어 배포 방식을 선택한다.
- [ ] 인증/금융: 활성화할 실제 OAuth 제공자, 테스트 계정/메일 제공 권한, 실금융 알림 시험 및 실은행 연동 계약·범위를 별도로 승인한다.
- [ ] 개인정보: 수집·보유 목적, 거래/계정 삭제 처리기한, backup 최대 잔존기간·복원 정책, 고지/동의 문안과 문의 담당자를 승인한다. **거래 복원 30일을 전체 개인정보 보존기간으로 자동 채택하지 않는다.**
- [ ] 운영 복구: 허용 중단 시간·데이터 손실 범위, 변경 시간, rollback/forward-fix 승인자, kill switch와 사고 대응 담당자를 정한다.
- [ ] 공개 권한: Git push 보류 해제, 새 원격 CI, 운영 migration, 서비스 배포, 서명키 생성/사용, 스토어 제출을 각각 필요한 시점에 승인한다. 하나의 승인이 나머지를 포괄하지 않는다.

### 검증 기록에 남길 최소 항목

`검사명 / 후보 SHA / 실행 환경 alias / 시작·종료 시각 / 명령 또는 도구 버전 / PASS·FAIL·미실행 / 비밀 없는 증거 경로 / 담당자 / 남은 항목`을 남긴다. 실제 자격·연결 문자열·금융 본문·키 파일은 기록하지 않는다. 이 문서의 체크박스는 점검 계획이며, 작성만으로 Task 8이나 출시 전체를 완료 처리하지 않는다.
