# Android 글꼴: Noto Sans KR, Noto Sans, Inter

공식 [Google Fonts Noto Sans KR 배포본](https://github.com/google/fonts/tree/b38c5c93af322c45f633e17ac440ec1e6c94d489/ofl/notosanskr)의 `NotoSansKR[wght].ttf` 원본을 수정 없이 앱에 내장한다. 글꼴 저작권 고지와 [SIL Open Font License 1.1 원문](android/src/main/assets/licenses/NotoSansKR-OFL.txt)은 APK의 `assets/licenses/NotoSansKR-OFL.txt`에도 포함된다. 글꼴 단독 판매나 별도 라이선스 부여를 허용한다는 뜻이 아니다.

- 고정 리비전: `b38c5c93af322c45f633e17ac440ec1e6c94d489`. Git blob SHA-1: 글꼴 `b386890ba945e1f39448a6b59f20c5d194f58808`, 라이선스 `1c9f43281b8f216c5461fe9ac729afbade7724e4`.
- Git에는 대형 글꼴 바이너리를 저장하지 않는다. [빌드 준비 스크립트](prepare-noto-sans-kr.cjs)가 공식 고정 리비전에서 가져온 10,414,588바이트의 SHA-256(`194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252`)과 헤더를 검증한 뒤 Android 생성 리소스에 쓴다. Gradle `preBuild`와 모바일 글꼴 테스트가 동일한 준비 코드를 쓴다.
- 첫 빌드에는 공식 원본 다운로드가 필요하다. 이후 같은 모듈의 무시된 `android/.gradle/account-book-fonts` 캐시를 매번 검증해 재사용하며, `gradlew --offline`에서 검증한 파일이 없으면 빌드가 실패한다. 손상된 파일은 빌드를 중단하고, 해당 생성물·캐시를 정리한 뒤 다시 받는다. 앱 실행 중 파일을 내려받지 않는다.
- 로컬 Expo 패키지가 앱 시작 시 한 번 RN에 `Noto Sans KR`을 등록한다. 앱 화면마다 다시 로드하거나 네트워크/로그인/권한을 기다리지 않는다. 모든 굵기가 **한 파일**을 참조하며, XML에서 `wght` 100–900을 지정한다. API 28 미만의 일부 Android/RN 경로는 보통/굵게만 구분할 수 있다.
- 공통 `Text`와 `TextInput`의 기본은 Noto Sans KR이다. 확정 인증 보드(119:826)가 지정한 보조 라벨·입력값에는 같은 Google Fonts 커밋에서 받은 가변 서체 두 개를 명시한다. Android 10 이상은 Inter/Noto Sans에 없는 한글을 내장 Noto Sans KR로 이어 그리고, 세 서체 모두에 없는 글자는 시스템에 맡긴다. API 29 미만은 Android 시스템의 한글 폴백을 사용한다. 기기·앱별 글자 확대는 변경하지 않는다.

| 고정 리비전의 출처 | 로컬 파일 | 원본 Git blob SHA-1 (글꼴 / 라이선스) |
| --- | --- | --- |
| [Google Fonts / Inter](https://github.com/google/fonts/tree/b38c5c93af322c45f633e17ac440ec1e6c94d489/ofl/inter) | `res/font/inter_variable.ttf` · `assets/licenses/Inter-OFL.txt` | `047c92f6e2212473dc436020afed689527076d44` / `21f6aff961064c2e429f570995e446bcdd555422` |
| [Google Fonts / Noto Sans](https://github.com/google/fonts/tree/b38c5c93af322c45f633e17ac440ec1e6c94d489/ofl/notosans) | `res/font/noto_sans_variable.ttf` · `assets/licenses/NotoSans-OFL.txt` | `75575046c015ff623a848096a15779867ba71453` / `6843f31878c9945e1e71e1baa275546b4eefead8` |
