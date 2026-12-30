# P0-2 · 안드로이드 은행 푸시 합성 검수

이 절차는 실은행 시험이 아니다. 카카오톡·문자·일반 앱·운영 장부에는 적용하지 않는다. `com.accountbook.dev.qwenscenario` 한 패키지·연결한 시험 단말 하나·`https://localhost:3419` 폐기용 장부만 사용한다.

## 시작 전

1. PR의 정확한 소스에서 arm64 Debug Qwen 변형을 빌드한다. `apps/mobile/android`에서 `EXPO_PUBLIC_API_ORIGIN=https://localhost:3419`로 `-I ../tooling/reminder-probe/probe.gradle :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -PaccountBookSyntheticCapture=true -PaccountBookBackgroundCapture=true -PaccountBookSyntheticQwen=true "-Pandroid.kotlinVersion=2.3.20"`을 준다. Gradle은 JDK 25를 쓰되 포함된 RN 빌드에는 설치된 JDK 17을 toolchain으로 등록한다. 공식 글꼴 지문 검사, 시험 TLS, manifest 권한, APK 서명·SHA-256·패키지·LiteRT 탑재 여부를 대조한다. 일반 앱은 덮어쓰지 않는다.
2. 모의 모델이 아닌 고정된 Qwen 모델을 검수 패키지 전용 저장소에 넣고, 읽기 전용·파일 지문을 확인한다. `tests/e2e/device/run.ts --bill-scenario`를 폐기용 PostgreSQL·로컬 시험 CA와 함께 실행한다.
3. 알림 접근을 끈 상태로 새 시험 계정에 로그인해 앱의 빈 장부/서버의 거래·접수 0건과 유효한 Android 세션을 확인한다. 사용자가 이 시험 앱에만 알림 접근·동의·기기 지정을 하고 직접 판독을 시작한다. 각 게시 직전 같은 세션의 서버 권한·활성 동의·만료 시각을 다시 확인한다. 이전 계정·세션의 결과나 개인 알림을 읽지 않는다.

## 한 번에 하나씩

역할별 기대값은 아래와 같다. 각 게시 전후의 차이를 확인한다. Qwen 시험 변형은 판독 세션당 모델을 한 번만 호출한다. 제외 사례는 모델을 아직 호출하지 않은 활성 판독에서 먼저 게시하고, 각각 장부가 늘지 않는지 본 뒤 같은 세션에서 양성 출금을 확인한다. 양성 입금은 판독 중지 후 새 세션에서 실행한다. 모델을 이미 실행한 세션에서 제외 사례를 건너뛴 결과는 보류 검증에 포함하지 않는다.

| `-Case` | 기대 판독 | 격리 장부와 접수 |
| --- | --- | --- |
| `qwen-rule` | 고정 KB 규칙, Qwen 불필요 | 모의상점 지출 4,900원 각각 +1 |
| `qwen-out` | 일반 태그, 잔액·수수료와 거래액 구분 | 모의하늘상점 지출 2,340원 각각 +1 |
| `qwen-in` | 일반 태그, 줄 순서와 다른 거래 필드명 | 모의가람서점 수입 6,730원 각각 +1 |
| `qwen-conflict` | 거래액 근거가 두 개, 보류 | 각각 +0 |
| `qwen-pending` | 완료가 아닌 예정 거래, 저장 금지 | 각각 +0 |
| `qwen-cancelled` | 승인 취소, 현금 입출금으로 기록하지 않음 | 각각 +0 |
| `qwen-ad` | 광고, 거래와 무관 | 각각 +0 |

호스트에서 `pwsh -File apps/mobile/tooling/post-synthetic-notification.ps1 -AdbPath <경로> -Serial <승인 단말> -Case <이름> -QwenApkSha256 <검수 APK 지문>`을 실행한다. 스크립트는 기본 Android 사용자(0), 합성 전용 설치본과 리스너를 확인하고 정해진 문구만 게시한다. 실제 판독·장부 저장 결과나 세션 동의는 스크립트 성공과 별도로 확인해야 한다. PowerShell의 호스트 회귀는 `pwsh -File apps/mobile/tooling/tests/qwen-device-experiment.test.ps1`로 실행한다.

같은 **접수 이벤트** 재전송을 확인할 때는 인증된 격리 경로의 같은 이벤트 ID와 본문을 사용한다. Android 알림을 새로 게시하는 것은 새 이벤트이며 동일 재전송 증거가 아니다. 판독 중지 후 대응 시험은 저장 +0, 접근 해제 후 도구가 게시를 거부하고 저장이 늘지 않아야 한다. 앱에 표시된 행을 접수와 대조하고, 권한 해제 확인 후 이 시험의 USB 포워딩과 소유한 시험 서버·DB만 닫는다. 원문이나 인증 정보를 기록하지 않는다.
