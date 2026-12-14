# Android 내 정보·환경 설정·스플래시 Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 내 정보에서 본인 계정과 거주지를 확인하고, 별도 페이지에서 글자 크기를 조절하며, 앱을 열 때 로고 전체가 보이게 한다.

**Architecture:** 계정 데이터(확인된 이메일·닉네임·거주지)는 로그인한 소유자에게서만 읽고, 글자 크기는 기기 설정으로 분리한다. 앱 시작 시 운영체제가 그리는 스플래시와 React Native 첫 프레임을 별도로 검증한다.

**Tech Stack:** React Native / Expo, Android resources·Gradle, TypeScript·Zod, BFF·API·PostgreSQL, Vitest, ADB.

**Spec:** [글자 크기와 거주 국가](../specs/2026-12-02-android-text-size-residence-design.md) 및 12/02 추가 지시(로고 잘림, 닉네임·이메일, 6메뉴, 환경 설정 페이지).

## Global Constraints

- 신규 회원은 이메일 인증 후 첫 로그인 → 필수 국가(복수 시간대만 지역) → 홈. 사진·생년월일·관심사는 선택이다. 기존 회원은 즉시 장부 진입, 다음 프로필 저장 시 국가 확인. 기존 시간대나 과거 장부 날짜를 일괄 변경하지 않는다.
- 글자 크기 기본은 ‘기기 설정 따름’. 추가 단계는 ‘크게 · 더 크게’. 휴대폰 전체 설정과 TalkBack을 바꾸지 않는다. 위치 권한, 새로운 개인정보 로그, 운영 DB 변경, 운영 메일 발송, 배포 없음.
- 내 정보의 기존 여섯 항목을 유지한다. 환경 설정만 새 독립 페이지로 만든다. 알림 동의·철회처럼 이미 동작하는 기능에는 계속 접근할 수 있어야 한다.

## Review Focus

1. A 계정 지연 응답이 B 계정의 이미지·닉네임 옆에 나타나지 않는가? (1)
2. 기존 가입 이력이 있지만 새 필수 국가가 비어 있는 회원을 신규로 오인하지 않는가? (2)
3. 여러 시간대 국가에서 다른 나라로 전환할 때 잘못된 지역이나 과거 날짜가 저장되지 않는가? (2)
4. 큰 글자에서 확인 버튼·긴 이메일·금액이 잘리지 않고 화면 뒤로가기가 내 정보로 돌아오는가? (1, 3)
5. 투명 이미지 바깥 크기만 검사하고 시스템 마스크에 의해 잘린 실제 로고를 놓치지 않는가? (4)

### 1. 내 정보의 계정 표시

**Files:** `packages/contracts/src/profiles.ts`, `apps/web/src/app/api/native/profile/route.ts`, `apps/mobile/src/ui/dashboard-profile.tsx`; tests: `packages/contracts/src/profiles.test.ts`, `apps/mobile/src/ui/dashboard-profile.test.ts` 및 네이티브 프로필 경로 시험.

**Interface:** 인증된 소유자 전용 프로필 읽기에 `verifiedEmail: string | null` 추가. 닉네임은 기존 `nickname` 사용. 입력·수정 계약에는 이메일을 추가하지 않는다.

- [ ] 먼저 합성 계정 두 개로 `rememberedEmail=A, session=B → B만 표시`, `signOut → 이전 값 없음`, `verifiedEmail=null → 이메일 확인 불가`, 긴 이메일 줄바꿈 시험을 작성하고 실패를 확인한다.
- [x] 세션을 확인한 서버에서 그 소유자의 검증된 이메일만 응답하고 캐시하지 않는다. 사진 옆에 닉네임 위·이메일 아래로 표시한다. 로딩·오류에는 이전 값으로 대체하지 않는다.
- [ ] `pnpm test:workspace`에서 계약·서버·앱 시험을 확인한다. 계정 전환 중 지연 응답도 별개로 검증한다.

### 2. 거주 국가와 지역

**Files:** `packages/contracts/src/profiles.ts`, 새 `packages/contracts/src/residence-catalog.ts` 및 버전 고정 IANA 데이터, `apps/api/src/profiles/profiles.repository.ts`, 새 `supabase/migrations/*_profile_residence.sql`, `apps/mobile/src/ui/{onboarding-screen,residence-screen,dashboard-profile}.tsx`.

**Interface:** `zonesForCountry(code: string): readonly string[]`; 국가·IANA 시간대를 한 요청으로 검증·저장한다. 가입 당시 결정한 서버 플래그 `residenceRequired`를 사용하고 현재 국가가 비었거나 과거에 네이티브 가입했다는 사실만으로 신규 여부를 추정하지 않는다.

- [ ] 단일(KR), 복수(US), 매핑 없음, 국가 변경 후 옛 지역 제출, 저장 실패·취소, 정책 도입 전·후 가입 분기 시험을 먼저 실패시킨다.
- [x] 국가·지역 조합에 검증된 목록을 앱과 서버가 공유한다. 단일은 자동 확정, 복수는 선택 필수. 매핑 없는 국가는 임의 시간대를 확정하지 않고 안내한다. 기존 기록과 기존 회원 접근을 보존하는 가산형 스키마만 검토한다.
- [x] 가입 첫 진입과 내 정보 편집, 기존 날짜 기준 설정 진입점을 같은 선택기로 연결한다. 과거 거래는 재계산하지 않는다. 국가 미확정 저장은 차단하되 사진 등은 선택으로 유지한다.
- [ ] `pnpm test:db`(격리 DB), `pnpm test:workspace`로 전후 계정·자정과 월말 날짜 보존·재로그인 결과를 확인한다.

### 3. 환경 설정 페이지와 앱 글자 크기

**Files:** 새 `apps/mobile/src/ui/environment-settings-screen.tsx`, 새 `apps/mobile/src/platform/text-size-preference.ts`, 새 `apps/mobile/src/ui/app-typography.tsx`, `apps/mobile/app/{index,_layout}.tsx`, `apps/mobile/src/ui/dashboard-profile.tsx`, 인증·홈·장부·분석의 텍스트/입력 컴포넌트.

**Interface:** `TextSizePreference = 'system' | 'large' | 'extraLarge'`; 공통 글자와 입력에서 OS 설정을 존중하며 추가 확대. 선택 중인 값과 저장된 값을 분리한다.

- [ ] 메뉴 → 환경 설정(모달 아님) → 뒤로 → 내 정보, `이번 달 지출 123,450원` 미리보기, 적용 전 취소, 적용 후 재실행·기본값 복귀 시험을 먼저 실패시킨다.
- [x] 독립 화면과 시스템 뒤로가기를 연결하고 기존 로그아웃 확인 및 알림 관리 경로를 보존한다. 기기 로컬에 표시 옵션만 저장한다. 환경 설정에서 거주 시간대 수동 입력은 제거한다.
- [ ] 확대를 공통 글자·입력에 적용하고 버튼 높이·줄바꿈·6메뉴 배치를 확인한다. `pnpm --filter @account-book/mobile test` 및 `pnpm typecheck`로 검증한다.

### 4. 시작 로고와 같은 APK 검수

**Files:** 공통 리소스 생성기 `apps/mobile/tooling/brand-launch-resources.cjs`, 진입점 `apps/mobile/tooling/{with-brand-launch.cjs,reminder-probe/probe.gradle}`, `apps/mobile/tooling/reminder-probe/verify-brand-launch.cjs`, `apps/mobile/app/index.tsx`, `apps/mobile/assets/auth/splash-logo.png` (원본 편집이 꼭 필요할 때만).

- [ ] 기존 APK를 콜드 시작해 시스템·앱 첫 화면을 각각 식별한다. 로고 실내용의 좌우 끝·상하 여백과 가운데 정렬을 기록하고 해당 문제를 잡는 리소스 검사를 먼저 추가한다. APK 실행 성공만으로 외형을 판정하지 않는다.
- [x] 문제를 재현한 레이어에만 보정한다. 비율 유지·중앙 맞춤과 실제 마스크 안전 여백을 지킨다. 다른 화면에서 쓰는 브랜드 자산을 일괄 축소하지 않는다.
- [ ] 새 합성 APK를 빌드하고 파일과 설치본 해시를 대조한다. 콜드 시작 연속 프레임, 나라 선택, 두 계정의 프로필, 설정 페이지·물리 뒤로가기, 큰 금액·키보드·재실행을 같은 APK로 검수한다. 개인 메일과 장부는 촬영하지 않는다.
- [x] 기능별 테스트·리뷰·미검증 → 기획전략 → PM으로 전달한다. 팀 현황판·Notion에는 앱 동작이 바뀌거나 검증된 만큼만 기록한다.

**실행 기록:** 앱·합성 서버 검사와 Android 17 한 대의 관찰 결과는 [PM 현황판](../../status/account-book-pm.ko.md)에 기록했다. 설치본 SHA-256은 `DFF42B9FE9E565D50EB54262CFA23041712D53DD68783F1A8B2D8E4BB0B079CD`. 복합 체크 항목은 일부 관찰만으로 닫지 않는다. 시스템 시작 로고 순간 외형·모든 확대 상태·실메일은 인수하지 않았다.
