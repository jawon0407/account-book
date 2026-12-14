# Android 알림·거래 검증 마무리 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. 사용자의 기능 묶음 후 일괄 검사 지시가 TDD 순서보다 우선한다. 범위가 같은 기존 승인 사항을 다시 질문하지 않는다.

**Goal:** 최신 APK의 수집 안전 경계와 거래 관계·통계를 검증한 뒤 실제 금융 알림 처리 및 확인 필요 안내를 구현·검증한다.

**Architecture:** 기존 Android 네이티브 수집 → HTTPS BFF → NestJS → 개인 원장 경계를 유지한다. 거래 저장과 사용자 안내는 분리한다. 안내는 원장이 아닌 확인 사유를 기준으로 묶고, 일반 대화·원문·OTP를 저장하지 않는다.

**Tech Stack:** Kotlin, React Native/Expo, TypeScript, Next BFF, NestJS, PostgreSQL, Vitest, Playwright.

**Spec:** `../specs/2026-10-13-notification-ledger-data-flow-design.md` 및 사용자가 이번에 확정한 두 묶음. 이전 `2026-11-11-ledger-completion-4-8.md`의 구현 결과를 이어받는다.

## Global Constraints

- 시작 기준 `4ae9f55`, 기존 `feature/bank-state-transitions` worktree를 사용한다. 루트 checkout의 무관한 변경을 건드리지 않는다.
- 이번 A = 최신 APK + 기존 4·5단계 실기기. 이번 B = 기존 2·3단계 실제 알림·안내. A의 필수 검증을 마친 뒤 B를 활성화한다.
- 모바일 가입/소셜/복구 마무리(기존 7단계), 이후 전체 출시 QA·보안 감사·배포(기존 8단계)는 보류한다. 이번 변경의 안전 경계 검사와 기능 검증은 생략하지 않는다.
- 원격 push 및 운영 DB/서비스 변경 금지. 검증한 변경만 로컬 커밋한다. 문서에 구현/자동검사/실기기/실제출처 결과를 따로 기록한다.
- 합성 시험은 합성 전용 APK·격리 계정·폐기형 로컬 DB만 사용한다. 실제 금융 알림 시험 전 데이터 범위·저장 위치·기기 권한을 사용자에게 안내한다.
- Android 접근 및 안내 표시 권한은 사용자가 직접 허용한다. 과거 알림/문자함/대화 조회, READ_SMS/READ_CONTACTS, 전체 알림창·무필터 logcat 수집 금지.
- 여러 기기 로그인, 수집 1대, 명시적 시작, 갱신·철회 시 안전한 중지 및 수동 재시작을 유지한다. 부팅/강제종료 뒤 무인 상시 수집으로 확대하지 않는다.
- 미분류 및 계좌 미지정도 명확한 입출금이면 원장·전체 합계에 포함한다. 중복 의심 후보는 확인 전 추가 합계 0이다.
- 은행/토스 자동 연결은 5,000ms 이내 및 기존 안전 조건 전부 충족 시만. 지연 건은 승인된 후보 정책을 유지한다.
- 안내는 첫 새 사유부터 고정 60초 창, 창 연장 없음, 해결 건 제외, 같은 사유 재안내 없음, 일일 독촉 없음. OS 정확한 배달 시각을 보장하지 않는다.
- 잠금화면 금융정보 기본 숨김, 자기 알림 재수집 방지. 계정 전환 시 이전 계정의 건수·표시·이동 링크 노출 금지.
- 원문/미전송 금융 payload 영속 보관 및 자동 POST 재전송 금지. 최소 실패 표식만 계정 격리·최초 실패부터 최대 30일, 해결 시 조기 정리.

## Review Focus

1. 합성 APK와 실제 출처 APK 혼동: 빌드 플래그·파일 해시·동의 범위 대조 없이는 실제 활성화 금지.
2. 같은 분/금액의 별개 거래와 지연 중복: 합계 증가 여부 및 사용자 수정 보존을 각각 검증.
3. 안내 예약 중 분류·삭제·계정 교체: 전송 직전 최신 사유/계정 검증, 오래된 안내 취소.
4. 복합 환불/보상을 연결하는 UI와 DB 결과 차이: 모바일 입력 전 과정을 검증하고 API 생성으로 대신하지 않음.
5. 사용자 기기 시간대·조회 기간 변경: 장부 날짜 보존과 전체 조건 합계 일치. 페이지 합계를 전체로 오인하지 않음.

## Task A1: 최신 APK 및 시험 환경 확인

**Files:** 기존 `apps/mobile/tooling/build-android-synthetic.ps1`, `scripts/mobile-local/*`는 조사 대상으로만 시작한다. 소스 결함 재현 시에만 수정한다. 결과는 `docs/status/2026-11-11-capture-and-ledger-closeout.ko.md`, 비공개 증거는 새로운 `output/` 하위 경로.

**Interfaces:** 기존 합성 HTTPS 인증/BFF/API/로컬 DB, 네이티브 `BackgroundRuntime`과 세션 갱신 중지 계약.

- [ ] USB 연결·앱 전경, APK 해시 및 합성 플래그, TLS 유효성·localhost 격리 확인.
- [ ] 현재 소스와 APK의 네이티브 입력 동일성 대조. 다르면 기존 클린 빌드 도구로 재빌드·설치.
- [ ] 합성 로그인·기존 원장 복원. 실제 비밀번호 입력 금지.
- [ ] 명시적 시작 → 새 합성 알림 저장 → 홈/잠금에서 새 합성 알림 → PC/API/DB 대조.
- [ ] 인증 갱신/만료·중지·OS 권한 철회 뒤 미저장. 재허용/복귀만으로 자동 시작하지 않음.
- [ ] 시험 뒤 동의·대표 기기 및 OS 접근 정리. 필요한 권한 조작만 사용자에게 요청.

**Acceptance:** 성공 양성 대조 후 중지 음성 대조가 있어야 한다. APK 설치/이전 APK 성공만으로 완료하지 않는다.

## Task A2: 거래 관계·통계 실기기 완결

**Files (defect-only):** `apps/mobile/src/ui/ledger-relations-{screen,edit-screen,picker,delete-screen}.tsx`, `ledger-summary-screen.tsx`, `apps/mobile/src/ledger/{relations-model,ledger-summary-model}.ts`, 관련 API/DB는 재현 원인에 한정. 기존 시험은 보존하고 해당 경계에 보강한다.

**Interfaces:** 기존 purchase-groups/transfer-links/transaction-trash/opening-baselines/ledger-summary 계약. 다른 구매·원래 원장 ID·금액·날짜 불변.

- [ ] 서로 다른 지출 2건·환불 입금 2건을 같은 구매로 UI에서 배분·저장·수정·재조회. 초과 보상 명시 확인.
- [ ] 다른 구매 불변, 입금 초과 배분 거절, 수정 충돌 시 덮어쓰기 없음.
- [ ] 큰 관계/휴지통 목록 다음 페이지 및 상세 진입. 목록과 상세 금액 일치.
- [ ] 이체 원금/수수료, 연결 묶음 삭제·복구, 시작 잔액 미설정/0/해제 회귀.
- [ ] 전체/일/주/월/년/직접 기간 × 전체/특정/복수 계좌 × 전체/특정/복수 카테고리의 대표 동등 분할 행렬.
- [ ] 직접 범위와 기간 preset 배타, 필터 초기화·빈 결과·페이지 이동 후 전체 합계 유지.
- [ ] 월/연도 넘어가는 환불, 이체 한쪽만 선택, 미분류/미지정, 삭제·복구 후 합계. 기대값을 UI/API/DB 독립 계산으로 대조.
- [ ] 같은 변경이 PC에 보이는지 기존 Playwright 동선으로 대조.

**Acceptance:** 기존 전체·월별 성공 외에 복합 입력 전 과정과 나머지 기간/필터 경계가 현재 APK/번들에서 확인되어야 한다. 전체 조합을 시험하지 않았다면 사용한 행렬과 제외 범위를 명시한다.

## Task B1: 실제 알림 출처·형식 연결

**Modify:** `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/{NotificationAccessService,NotificationSourceParser,FinancialNotificationParser,BackgroundNotificationEngine}.kt`, 기존 Kotlin 판독/전송 시험 및 `apps/mobile/tooling/test-notification-native.ps1`.

**Create (responsibility split):** 같은 디렉터리의 `NotificationEnvelope.kt`, `FinancialMessageParser.kt`; 실제 출처 지원표 문서. 새 파일은 은행 parser와 메시지 envelope 판독을 분리하며 기존 큰 파일에 모두 추가하지 않는다.

**Interfaces:** 기존 CashPreview/CaptureEvent와 서버 parserVersion/source 계약 재사용. 새 출처가 계약을 바꾸면 `packages/contracts/src/notification-*.ts`, BFF/API 접수 정책·해당 회귀를 함께 수정한다.

- [ ] KB·카카오뱅크·토스의 실제 제공 형식과 기존 parser fixture를 대조. 합성 템플릿을 실제 관찰 형식으로 포장하지 않음.
- [ ] 카카오톡·문자 알림의 title/text/bigText/MessagingStyle 제공 범위를 문서·비식별 샘플로 확인. 일반 대화·OTP·승인/예정·그룹 요약·숨김 본문 제외.
- [ ] OS 출처 앱과 거래 은행 단서를 구분. 발신 표시 이름은 은행 인증 증거로 사용하지 않음.
- [ ] 미지원/핵심 불명확/명확 입출금 결과를 구분. 미확인 형식에 느슨한 정규식을 적용해 자동 거래 생성하지 않음.
- [ ] 계좌 자동 연결·규칙·지연 후보·5초 안전 연결·정상 반복 거래를 묶음 검사.
- [ ] 합성 전용 검증 후 사용자에게 실제 처리 범위 안내. 현재 지원 가능한 출처별 실제 알림 실기기 검증 및 결과 표 작성.

**Acceptance:** 출처별 구현/합성/실기기/실제 형식 관찰을 각각 표시. 실제 알림 미발생·본문 숨김은 미검증/제약이며 PASS가 아님. 새 거래를 만들기 위한 송금·결제를 대신 실행하지 않는다.

## Task B2: 확인 필요·저장 실패 안내

**Create (proposed):** `apps/mobile/src/collector/review-notices.ts`와 해당 시험, native `ReviewNoticeScheduler.kt`, `ReviewNoticePublisher.kt` 및 새 지원표/검증 기록.

**Modify:** native `AndroidManifest.xml`, `NotificationAccessModule.kt`, `BackgroundNotificationRuntime.kt`, `BackgroundHttpsTransport.kt`; 모바일 `src/platform/notification-access.ts`, `src/collector/{android-notification-access,background-runtime}.ts`, 안내 권한/목록 이동 UI. 서버의 최신 사유 조회·원자적 안내 표식은 B1 완료 후 기존 응답과 대조하여 정확한 변경 파일/DDL을 먼저 기록한다.

**Interfaces:** 거래 저장 즉시 진행, 안내만 고정 60초 묶음. UI 표시 권한과 수집 접근 권한은 독립. 발송 전 서버 최신 확인 사유를 대조하고 같은 사유의 중복 안내를 차단한다.

- [ ] 새 미분류·계좌/시각/상대 확인·중복 후보 안내를 구분. 같은 거래의 여러 사유는 1건으로 계산.
- [ ] 60초 내 추가 건으로 예약 연장 없음. 분류/삭제/제외 시 제거하고 남은 사유 0이면 취소.
- [ ] 안내 클릭은 해당 계정 인증 후 확인 목록으로 이동. 클릭/알림 지우기를 해결 처리로 쓰지 않음.
- [ ] 표시 권한 거절·채널 차단 시 앱 안 목록 유지. 잠금화면에 이름·금액·계좌 출력 금지.
- [ ] 로그인 변경·철회·기기 교체 시 이전 안내 취소 및 계정 격리. 자기 알림 재수집 금지.
- [ ] 미저장 확정/저장 결과 불명 안내를 분리. 불명 상태에 수기 중복 입력을 바로 권하지 않음. 원문 없이 최소 실패 표식만 유지.
- [ ] 가상시계/계약/DB/Android 묶음 검사 후 실제 OS 안내·이동·해결 취소·중복 방지 실기기 확인.

**Acceptance:** 실제 OS 알림을 확인해야 완료. 앱 안 문구만 있거나 모의 publish 성공만으로 완료 처리하지 않는다.

## 실행·진행 원칙

- A1/A2 필수 증거가 확보되지 않으면 A를 완료 체크하지 않는다. 장치가 막혀도 문서·격리 시험 준비는 진행할 수 있으나 B 실제 활성화로 건너뛰지 않는다.
- 각 묶음 후 관련 단위/타입/lint/DB/Android/PC 검사를 일괄 수행한다. 결함 수정은 원인과 재현 자료·수정 후 결과를 남긴다.
- QA 결과는 대상 한정이며 이후 전체 출시 QA·CSO 통과를 대신하지 않는다.
- 진행 현황과 노션에는 비밀값·실제 금융 원문·기기 식별자를 제외한다.

## 작업 규모

A는 검증 중심이므로 제품 변경 파일 수를 미리 부풀리지 않는다. B는 native·mobile·접수/조회 계약을 가로지르는 중~대규모이며, 조사 기준 약 15~25개 제품 파일과 관련 시험·문서가 예상된다. 정확한 파일/변경량은 B 착수 전 계약 대조 후 갱신한다. 서버 안내 상태가 추가되면 DB 권한·경쟁·이관 시험도 포함하며 대규모 원장 재설계로 확대하지 않는다.
