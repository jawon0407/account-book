# Android 온디바이스 알림 그래프 1차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task in this session. Steps use checkbox (`- [ ]`) syntax for tracking. Use one independent review at the end.

**Goal:** KB 모양 합성 알림으로 권한 경계와 장부 기록 결정을 실행 가능한 그래프로 검증하고, 실제 금융 입력을 열기 전에 Android 단독 실행 가능성을 판정한다.

**Architecture:** 기존 Android 수신·서버 권한 확인 경계를 보존한다. 일반 장부와 선택형 비교는 서로 다른 출력 타입을 사용한다. JS LangGraph는 판독 순서와 분기를, 온디바이스 추론 어댑터는 모델 실행만 담당한다. 한쪽을 모의 객체로 검증한 것을 실제 모델 탑재라고 보고하지 않는다.

**Tech Stack:** 기존 Expo/React Native, TypeScript, Kotlin, Vitest; 합성 시험 전용 LangGraph JS와 Android용 LiteRT-LM 후보. 모델 배포·라이선스·기기 적합성은 먼저 확인한다.

**Spec:** [전체 설계·State·검증 기준](../specs/2026-11-26-android-local-notification-graph-design.md) · [도식 원본](../../../diagrams/android-local-notification-graph.mmd).

## Global Constraints

- 1차는 합성 입력만 사용한다. 운영 소스 목록, 알림 권한, 계정 동의, 앱의 서버 쓰기를 변경하지 않는다. 실데이터는 PC·USB·클라우드 모델로 보내지 않는다.
- 기존 서버 건별 검증을 유지한다. 실제 본문은 접근 자격 확인 전 열지 않는다. 처리 중 철회·시간 만료·계정 전환이면 생성된 후보도 저장하지 않는다. 실제 KB 파일럿은 별도 승인 후 최대 10분 또는 실제 입출금 1건이다.
- 백그라운드 앱 + Metro 종료는 검증 대상이다. Android 설정에서 강제 종료된 앱까지 판독한다고 약속하지 않는다. 장시간 모델 호출 때문에 현재 본문 접근 기한을 늘리지 않는다.
- 자동 게시 전 실제 현금 이동·방향·거래금액의 독립적 근거가 필요하다. 후보·평가 답·잔액을 거래로 생성하지 않는다.

## Review Focus

- 잔액과 거래액이 바뀌어도 정상 JSON일 때 → 근거 검증이 거절한다 (1).
- 지불 예정·카드 승인/취소·OTP가 거래처럼 보여도 → 장부 0건, OTP는 모델 호출도 0회 (1).
- 모델 반환 전 기기 지정이 해제되면 → 늦은 결과 무효, 전달 0건 (1, 2).
- RN 화면이 내려간 뒤 모델 초기화 또는 추론 실패 → 기존 규칙은 동작, 신규 형식은 확인 필요, 외부 재시도 없음 (2).
- 확장 본문이 없거나 한 입력의 금액이 둘일 때 → 필수 근거가 없으면 보류, 선택 정보가 없는 경우와 구분 (1).

---

### Task 1: 합성 판독 계약과 독립 검증기

**Files:** 생성 `apps/mobile/src/collector/notification-graph.ts`, `apps/mobile/src/collector/notification-graph.test.ts`. 기존 `modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/NotificationSourceParser.kt`(apps/mobile 기준)의 Record / ReviewFormat / Ignore와 대조. 실제 서비스 연결은 아직 하지 않는다.

**Interfaces:** `runNotificationGraph(input: GraphInput, deps: GraphDependencies): Promise<GraphDecision>`. 입력은 기기 내부의 출처·제목·본문·수신시각, 의존성은 현재 권한 검사·기존 규칙 판독·기기 추론이다. 후보는 합성 원문에서 방향·금액·상대명마다 근거 위치를 반환한다. 반환값은 8.2의 ValidationState 결정과 필요한 최소 필드다.

- [ ] 합성 테스트를 먼저 작성: `decision("체크카드출금 3,200 잔액 81,000", candidateAmount=81000) ≠ STORE`; 정확한 금액과 방향에 상대명 미상 → STORE_NEEDS_METADATA; 거래금액 둘이 충돌 → REVIEW_NO_POST. 알려진 형식이면 모델 호출 0회, OTP면 본문을 모델로 넘긴 횟수 0회. 승인/취소는 IGNORE, 지원 결제예정은 REMIND. 권한 해제 뒤 완료 → 저장 0건.
- [ ] `pnpm --filter @account-book/mobile exec vitest run src/collector/notification-graph.test.ts`로 미구현 실패를 확인한다.
- [ ] SDK 사용 버전을 호환성 검사 후 고정하고 StateGraph의 classify → rule / infer → validate를 컴파일한다. 검증기는 단순 JSON 타입이 아닌 해당 단어·금액 위치와 대조한다. 합성 비교를 위해 모델·출처 어댑터를 주입한다. 권한이 없을 때 본문을 미리 만드는 진입로는 허용하지 않는다.
- [ ] 같은 시험과 mobile typecheck가 통과하고, 합성 처리에서 서버 쓰기·원문 로그가 0건인지 확인한다. 제품·시험 파일만 별도 로컬 커밋한다.

### Task 2: PC 없는 Android 합성 실행 게이트

**Files:** 신규 네이티브 어댑터 `apps/mobile/modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/LocalNotificationInference.kt`, 합성 시험 `apps/mobile/modules/notification-access/android/src/test/kotlin/LocalInferenceTest.kt`; `apps/mobile/tooling/test-notification-native.ps1`의 테스트 목록, `apps/mobile/modules/notification-access/android/build.gradle`의 시험용 의존성 및 모듈 브리지, 합성 전용 실행 진입점. 운영 앱의 알림 수신 대상은 변경하지 않는다.

**Interfaces:** `LocalNotificationInference.infer(frame, deadline, isCurrent): CandidateResult`는 값+근거, 모델 불가, 근거 없음 중 하나를 반환한다. 취소 뒤 결과, 원문 로그나 분석 도구·외부 API 사용 금지. SDK 호환성 판정은 별도이며 Kotlin 라우터만 재현하면 «SDK 미검증»이다.

- [ ] 합성 테스트에서 모델 없음·기한 초과·권한 세대 변경은 후보 없음, 기존 규칙 정상이고 외부 호출 0회를 기대한다. 실제 SDK가 반환한 합성 후보도 1번과 동일한 검증기에 넣는다.
- [ ] 네이티브 검사기 `apps/mobile/tooling/test-notification-native.ps1 -JavaHome $env:JAVA_HOME -GradleCache $env:GRADLE_USER_HOME`와 1번 Vitest로 미구현 실패를 확인한다. 호환 기기·모델 용량·배포 권리·자원 제한을 확인한 뒤 동의된 시험 모델만 설치한다.
- [ ] 합성 빌드에서 번들된 그래프와 기기 모델을 호출한다. 네이티브 수신 스레드를 막지 않으며 모델이 준비되지 않은 경우 규칙/확인 필요로 종료한다. 시간이 지나거나 자격이 바뀌면 결과를 버린다.
- [ ] PC·USB·Metro 없이 앱 화면을 닫고 미리 예약된 합성 알림을 발생시킨다. 통신 기록에 모델 요청이 없는지, 실제 모델/SDK가 실행됐는지, 방향·금액·상대명, 처리시간·최대 메모리를 별개로 기록한다. 시험 실패 시 실제 출처 활성화·원격 모델 대체 없이 중단한다. 합성 결과·해당 변경만 로컬 커밋한다.

## 후속 묶음 (1차 완료 판정에 포함하지 않음)

- **소비패턴 분석·은행상품 검색:** 사용자가 정한 후속 제품 목표다. 장부에 기록한 내역을 분석하고 사용자에게 맞는 은행상품을 찾는 기능은 이번 알림 판독 시험과 분리한다. 상위 온디바이스 모델의 채택 여부는 이 후속 과제에서 판단한다. 이번 합성 KB 알림 시험 모델은 Qwen3-0.6B INT4로 한정한다.

- **로컬 장부·동기화:** 암호화된 사용자 범위 저장·이벤트 유일키·미동기화 표시부터 별도 계획화한다. 앱 재시작 및 서버 응답 유실 후에도 양쪽에 같은 거래가 1건인지, 다른 계정에서는 보이지 않는지 검증한다. 현재 서버 권한 검사 실패 시 실알림 읽지 않음은 그대로다.
- **선택형 독립 평가·형식 제안:** 8.3의 동일 실값·답 잠금·근거 필드 비교·취소 시 폐기를 별도로 검증한다. 원문 없는 패턴 후보만 선택 제출하고, 합성 반례 및 승인 전 운영 반영하지 않는다. 평가가 취소돼도 정상 장부는 영향을 받지 않는다.
- **출시 확인:** 별도 동의된 실알림 파일럿 전에 합성 실기기 결과와 독립 리뷰를 통과한다. 망 없이 모델이 돌 수 있는지와 망 없이 새로운 실알림을 수집해도 되는지는 다른 조건이다.
