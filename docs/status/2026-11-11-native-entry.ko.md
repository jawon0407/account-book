# 모바일 가입·복구·소셜 복귀 구현 범위

2026-11-11. 기능 묶음 구현 뒤 검사를 실행했다. TDD 또는 실제 제공자 성공으로 기록하지 않는다. 원격 push, hosted migration, 실제 키·메일·소셜 제공자 변경은 하지 않았다.

## 코드 경계

- 공유 계약: `packages/contracts/src/native-entry.ts`.
- BFF: `native-entry-service.ts`, `native-entry-controller.ts`, `native-entry-route.ts`, `native-flow-repository.ts`, `postgres-native-flow-repository.ts`.
- native API: `/api/native/auth/entry/start`, `/redeem`, `/availability`. 쿠키·Origin·브라우저 fetch 헤더·기존 bearer를 받지 않는다.
- 브라우저: `/api/auth/native/browser`, `/callback`. OAuth 시작 링크를 한 번 사용하고 개별 HttpOnly cookie로 콜백을 결속한다. 기존 웹 로그인 cookie는 가져오지 않는다.
- 저장: CLI로 만든 `20261111061658_native_entry_flows.sql`. BFF 전용 강제 RLS, 제한된 수명, 암호화 임시 자료, 원자적 단계 변경과 최종 DELETE RETURNING 소비를 사용한다. 이메일/비밀번호는 이 테이블에 저장하지 않는다.
- 앱: `EntryFlow`가 verifier를 OS SecureStore에 저장하고 동일 서버·설치에서만 복원한다. 콜백의 정확한 URI·state·flow를 검증하며 최종 교환 전에 저장된 proof를 삭제한다. 응답 유실은 자동 재시도하지 않는다. 중복 콜백·취소 후 늦은 자격 발급은 로그인으로 승격하지 않는다.
- 이메일 확인은 앱 로그인 세션을 만들지 않는다. 비밀번호 변경은 기존 복구 서비스의 일회용 변경·전체 로컬 세션 폐기 경계를 유지한다. 소셜 로그인만 최종 앱 PKCE 확인 후 Android 세션을 생성한다.
- 최초 거주 시간대 설정은 명시적 저장이며 건너뛸 수 있다. 알림 동의/권한/수집은 가입 및 최초 설정과 분리한다.

## 검증 기록

- 공유 계약 빌드 통과.
- 모바일·웹 타입 검사 통과.
- 첫 sandbox 임시 폴더에서는 Vitest 변환 캐시 rename EPERM으로 시험이 실행되지 않았다. 작업 폴더 안 TEMP 및 단일 worker로 재실행했다.
- 선행 대상 검사: 웹 인증 4파일 81건, 신규 공유 계약 2건, 모바일 전체 44파일 469건 및 실행 도구 16건 통과. 이후 보강 검사는 상위 최종 보고의 실행 결과를 따른다.
- PostgreSQL 실제 경쟁·권한 시험은 `tests/database/native-entry-flows.test.ts`에 작성했다. 다른 DB 작업과의 충돌을 피하기 위해 메인 작업자가 폐기용 DB 실행을 조정한다. 작성만으로 실행 통과를 의미하지 않는다.

## 남은 출시 게이트

- 현재 앱 URI는 `account-book-dev://auth-return`이다. 운영 식별자/검증된 app link/서명·도메인이 확정되지 않았으므로 `NODE_ENV=production`에서 이 신규 진입은 비활성이다. 기존 이메일 로그인은 바꾸지 않는다.
- 실제 Supabase 이메일과 각 공급자에 정확한 BFF callback 등록 및 성공/취소/재로그인 검증이 필요하다. Google·Kakao·Naver 활성 목록은 실제 호환성과 다르다. 현재 문서 작성 중 실제 콘솔은 조회/변경하지 않았다.
- Android cold/warm 복귀, 기본 메일 앱, TalkBack·큰 글자·키보드·뒤로가기, 최신 APK 실기기 및 독립 보안 검토는 코드 단위시험으로 대체하지 않는다.
- 임시 흐름은 새 요청 시 만료 행을 최대 500개 정리한다. 운영에서는 만료 임시 자격 자료의 주기적 정리/관측 작업도 필요하다.
- 앱은 코드 교환이 불확실하면 인증을 처음부터 다시 하도록 안내한다. recovery code는 callback 이후 최대 2분이며 입력 화면에서 안내한다.

공식 PKCE 계약은 [Supabase PKCE 안내](https://supabase.com/docs/guides/auth/sessions/pkce-flow)를 확인했다. changelog markdown은 이번 조회에서 오류가 발생했다. 기존 Supabase SDK 버전과 제공자 호출 방식을 변경하지 않았다.
