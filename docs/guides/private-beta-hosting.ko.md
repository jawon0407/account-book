# 개인 베타 호스팅 기반

Heroku의 베타 API와 Vercel의 베타 BFF만 대상으로 한다. 이 변경은 배포·DB 이관·회원가입·수집 활성화를 자동 실행하지 않는다. 기존 로컬용 API/BFF 시작 명령도 유지한다.

## 전용 배포 설정

| 설정 | Heroku 베타 API | Vercel 베타 BFF |
| --- | --- | --- |
| `PRIVATE_BETA_PROJECT_REF` | 별도 베타 Supabase의 프로젝트 ref | 같은 베타 ref |
| `PRIVATE_BETA_POOLER_HOST` | 해당 베타 Connect 화면의 Session pooler 호스트 | 같은 Session pooler |
| `SUPABASE_URL` | 해당 베타의 Auth HTTPS origin | 같은 Auth origin |
| DB URL (서버 비밀값) | `API_DATABASE_URL`, `app_api.<ref>` 역할 | `DATABASE_URL`, `app_bff_login.<ref>` 역할 |

DB URL은 지정한 베타 프로젝트, Session pooler 포트 `5432`, `/postgres?sslmode=verify-full`을 사용한다. 비밀번호 부분만 URL 인코딩한다. 관리자·운영 DB 연결, 기준 없이 선택한 호스트나 지원하지 않는 TLS 옵션은 거부한다. CA는 Supabase의 공개 인증서이며 [공식 SSL 가이드](https://supabase.com/docs/guides/platform/ssl-enforcement)를 따른다. 두 역할에 같은 비밀번호를 쓰지 않으며, 값은 Git·APK·CI 로그에 넣지 않는다.

기존 비공개 검수 환경에서도 **이 Git 판을 재배포하기 전** 두 서비스의 `PRIVATE_BETA_PROJECT_REF`를 확인해야 한다. ID는 연결 문자열이나 Auth 주소에서 자동 추정하지 않는다. 두 베타 설정 중 하나만 넣은 경우 일반 연결로 넘어가지 않고 중단된다.

- **Heroku:** 루트 `Procfile`은 전용 베타 진입점만 실행한다. 포트는 Cedar가 제공한 값을 쓴다. 별도로 승인된 DB 이관 후, `app_api`가 `app_private.private_beta_marker`에서 베타 ref를 읽고 실제 DB 역할과 이름이 일치할 때만 HTTP 리스너를 연다. 별도 인수 전에는 `BFF_AUTH_DISABLED=true`를 유지하며, 키 검증용 **공개** 키만 API에 전달한다.
- **Vercel:** Root Directory는 `apps/web`, Build Command는 `pnpm -w build:packages && node scripts/private-beta-preflight.mjs && pnpm build`로 설정한다. 배포 전용 검사는 개별 소켓에서 공식 CA TLS 연결, `app_bff_login` 역할, 세션 조회 가능 및 장부 직접 조회 불가를 읽기 전용으로 확인한다. 실제 세션 조회 SQL의 실행 여부는 보호 호스트에서 따로 시험한다. 보호를 해제하거나 보호용 비밀값을 앱에 넣지 않는다.

## 이번 범위 밖

유효 회원의 이메일/소셜 로그인, Vercel→Heroku→장부 전체 경로, 앱·PC 화면 없이 일상 기록하는 Android 베타는 후속 검수다. 기존 합성·단건 접수 정책은 변경하지 않는다. 운영 DB나 호스팅, GitHub `main`의 변경은 PR 리뷰와 별도 배포 승인까지 보류한다.
