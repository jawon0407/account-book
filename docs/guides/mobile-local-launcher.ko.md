# 모바일 화면 확인: PowerShell에서 실행

이 실행기는 **현재 Windows PC에 준비된 합성 테스트 환경**을 다시 켜는 도구입니다.
배포 서버나 실제 Supabase에 연결하지 않습니다. 앱의 새 기능을 완성하거나 APK를 재설치하는 도구도 아닙니다.

## 시작하는 방법

1. 휴대폰을 USB 데이터 케이블로 연결합니다. 테스트하는 동안만 USB 디버깅을 허용합니다.
2. Windows 시작 메뉴에서 **PowerShell**을 열고 아래 명령을 순서대로 실행합니다. 관리자 권한은 필요하지 않습니다.
3. 창에 **준비 완료**가 나오면 휴대폰에서 **Account Book Dev**를 엽니다.
4. 개발 서버 선택 화면이 나오면 `http://localhost:8081`을 선택하거나 입력합니다.
5. 로그인이 필요하면 아래 합성 테스트 계정만 사용합니다.

```powershell
cd "C:\Users\PC\OneDrive\문서\account-book\.worktrees\ledger-public-contracts"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\mobile-local\launch.ps1 -Action start
```

이 명령은 모바일 화면 서버(Metro)뿐 아니라 로그인·장부 조회에 필요한 로컬 인증·API·HTTPS 웹 서버도 함께 준비합니다. 화면 서버만 켜면 로그인부터 사용하는 흐름을 확인할 수 없습니다.

| 항목 | 합성 시험 값 |
| --- | --- |
| 이메일 | `verified@example.test` |
| 비밀번호 | `correct horse battery staple` |
| PC 확인 주소 | `https://localhost:3000/login` |

위 계정은 저장소의 테스트 인증 서버에 정의된 공개 시험 자료입니다. 실제 계정 비밀번호를 입력하지 마세요.
서버 재시작 시 시험용 인증 키가 새로 만들어지므로 앱에서 다시 로그인해야 할 수 있습니다.

시작 창은 준비 완료 후 닫아도 서버가 유지됩니다. 이미 실행 중이면 서버를 새로 만들지 않고 USB 연결만 다시 준비합니다.
USB가 연결되지 않아도 PC 서버는 켜집니다. 휴대폰을 연결한 후 같은 시작 명령을 다시 실행하면 됩니다.
두 대 이상 연결돼 있으면 임의로 고르지 않으므로 확인할 휴대폰 한 대만 연결해 주세요.

## 종료하는 방법

같은 프로젝트 폴더에서 아래 명령을 실행합니다. 이 실행기가 켠 인증·API·PC 서버와 Metro만 종료합니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\mobile-local\launch.ps1 -Action stop
```

- 이전부터 별도로 켜져 있던 Metro는 재사용하거나 종료하지 않습니다. 같은 프로젝트여도 테스트 서버 주소를 검증할 수 없어 시작을 중단합니다. 기존 실행 창에서 종료한 뒤 다시 시작해 주세요.
- 테스트 PostgreSQL 서버와 기존 장부 기록은 보존합니다. DB 삭제·초기화는 하지 않습니다.
- USB reverse 매핑은 남을 수 있지만 서버가 종료되면 통신하지 않습니다. USB를 분리하면 연결도 끊깁니다.
- 사용이 끝나면 USB 디버깅을 끄고 휴대폰 보안 설정을 원래대로 복원합니다.
- 알림 접근 권한은 화면 확인에 필요하지 않습니다. 이 도구는 해당 권한을 켜거나 알림을 보내지 않습니다.

## 현재 PC의 준비물

현재 기능 작업 폴더: `account-book/.worktrees/ledger-public-contracts`.
사용자 요청으로 시작·종료 CMD 두 파일은 삭제했습니다. 서버 스크립트와 기존 데이터는 유지합니다.

| 준비물 | 확인 위치 |
| --- | --- |
| Node 22.15.1 | 최초 실행 시 이미 설치된 Node를 `output/mobile-local/runtime/`에 보관 |
| Android adb | `output/mobile-local/tools/platform-tools/adb.exe` 우선 |
| PostgreSQL 17 | `output/mobile-local/tools/postgres17/bin/pg_ctl.exe` 우선 |
| 보존한 합성 DB 클러스터 | `%LOCALAPPDATA%/Temp/account-book-ingestion-20261102-runtime/data` |
| HTTPS 인증서·CA·키 | `output/android-device-2026-10-28/tls/` |
| API 빌드 결과 | `apps/api/dist/main.js` |
| 설치된 앱 | 휴대폰의 Account Book Dev |

현재 HTTPS 인증서는 **2026-11-11 13:17:38 한국시간에 만료**됩니다. 만료 시 실행기는 중단하며 인증서 검증을 우회하지 않습니다. 개발 인증서 갱신과 APK의 신뢰 설정 확인이 필요합니다.

`output/`이나 임시 DB 폴더를 정리하면 기존 준비물이 사라질 수 있습니다. 실행기는 이를 자동으로 재생성하지 않습니다.
새 PC에서 Git 저장소만 내려받은 경우도 별도의 Android/Node/DB/인증서 준비가 필요합니다.

## 오류가 나면

| 표시 | 해결 방법 |
| --- | --- |
| `USB_UNAUTHORIZED` | 잠금을 풀고 이 PC의 USB 디버깅 허용 창을 확인 |
| `USB_MULTIPLE_DEVICES` | 확인할 휴대폰 한 대만 연결 |
| `PORT_BUSY_3000` 등 | 기존에 수동 실행한 서버를 그 실행 창에서 종료 후 재시도. 실행기는 다른 프로세스를 강제 종료하지 않음 |
| `METRO_NOT_MANAGED` | 별도로 실행 중인 8081 Metro를 원래 실행 창에서 종료한 뒤 재시도. 같은 프로젝트도 환경변수가 다를 수 있어 재사용하지 않음 |
| `STOP_FAILED_RETRY` | 일부 서버 종료 실패. 제어 상태를 보존하므로 종료 명령을 다시 실행. 계속되면 점검 요청 |
| `LOCAL_PREREQUISITE_MISSING` | 오류 위에 표시되는 ‘찾지 못한 준비물’과 ‘확인 경로’를 확인. DB를 삭제하거나 초기화하지 말고 해당 화면을 공유 |
| `TEST_CERT_EXPIRED` | 개발 인증서 갱신 요청 |
| `ENV_AUTOLOAD_REFUSED` | 실제 서버용 환경변수와 합성 실행을 분리해야 함. `.env`를 임의 삭제하지 말고 점검 요청 |
| `DATABASE_IDENTITY_MISMATCH` | 대상 DB가 기대한 합성 DB인지 확인 필요. 실제 DB로 바꿔 실행하지 말 것 |
| `START_FAILED_SEE_LAUNCHER_LOG` | `output/mobile-local/launcher.log`의 마지막 오류 코드 확인 |
| `START_TIMEOUT_SEE_LAUNCHER_LOG` | 종료 명령 실행 후 로그와 백신/방화벽 상태 점검. 방화벽 전체 해제 금지 |

로그에는 개발 서버 진단 정보가 포함될 수 있으므로 전체 로그를 공개 GitHub에 올리지 마세요.
런타임·로그·실행기 토큰은 기존 `.gitignore`의 `output/` 규칙으로 제외됩니다.
PowerShell 실행 정책 옵션은 해당 프로세스에만 적용되며 PC 전역 정책은 변경하지 않습니다.

일부 실행 환경은 `%LOCALAPPDATA%`를 격리 폴더로 바꿉니다. 실행기는 해당 위치에 Android/PostgreSQL 도구가 없으면 현재 사용자의 `%USERPROFILE%/AppData/Local` 설치 위치도 확인합니다. 다른 사용자 폴더를 검색하거나 전역 환경변수를 변경하지 않습니다.

사용자 Cursor에서는 위 두 AppData 실행 파일이 실제로 없다는 `False/ENOENT` 결과가 확인되어, 기존 설치 도구의 복사본을 프로젝트의 `output/mobile-local/tools`에 준비했습니다(약 151MB, Git 제외). 이 복사본을 먼저 사용하며 DB 위치는 도구와 따로 찾습니다. DB를 복사·초기화하거나 다른 DB로 대체하지 않습니다. `output`을 삭제하면 도구 준비도 다시 필요합니다.

## 개발자용 점검

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/mobile-local/launch.ps1 -Action check
pnpm test:mobile-local
```

실행기는 현재 빌드된 API와 설치된 APK를 사용하고 Metro로 JS 화면 코드를 제공합니다.
JS/스타일 변경은 개발 서버에서 확인할 수 있지만 Android 네이티브 기능 변경에는 APK 재빌드·설치가 필요합니다.

## 이번 검증 범위 — 2026-11-03

### 최신 상태: Cursor의 실제 파일 없음에 대응 — 사용자 준비 완료 확인

앞선 환경변수 경로 보완만으로는 사용자 Cursor 오류를 해결하지 못했다. 사용자의 직접 확인 결과 adb/pg_ctl 모두 `Test-Path=False`, Node `ENOENT`였다. 에이전트 환경의 파일 존재·실행 성공을 사용자 환경 성공으로 확대하지 않는다.

- 도구 복사본 1,578파일·151.0MB 준비. 주요 실행 파일 adb/pg_ctl의 원본 대비 SHA-256 일치, Git ignore 확인. OS 설치·레지스트리·전역 PATH 변경 없음.
- 경로 선택 코드에서 프로젝트 도구 우선, 기존 DB 위치 독립 선택. 회귀 2건 실패 재현 후 실행기 13/13, scoped lint, diff 공백 검사 통과.
- 복사한 adb 37.0.1, pg_ctl/postgres 17.11 실행 성공. 에이전트 환경에서 시작 명령의 기존 서버 재사용·HTTPS 준비·USB 연결 성공. 이번에 DB를 중지/재기동하거나 초기화하지 않았다.
- 사용자가 후속 대화에서 같은 시작 명령의 ‘준비 완료’를 확인했다. 이는 실행기 준비 확인이며 모든 앱 기능의 실기기 검증 완료를 뜻하지 않는다.
- 전체 `pnpm test`는 기존 필수 Node/pnpm 버전 불일치로 중단. 전체 QA/CSO 재검증·실기기 UI 조작·커밋·푸시 없음. 기존 미커밋 문서 2개 해시 유지.

### 후속 수정: 시작 시 LOCAL_PREREQUISITE_MISSING

격리 실행 환경에서 `LOCALAPPDATA`가 실제 설치 폴더가 아닌 `Packages/sandbox…/AC`를 가리키며 같은 오류를 재현했다. 실제 Android 도구·PostgreSQL·DB 폴더는 남아 있었다. 현재 사용자 프로필의 기존 설치 위치도 검사하도록 보완했고, 실제 누락 때는 준비물 이름과 확인 경로를 표시한다.

- 오류를 재현한 환경의 사전 검사: 수정 후 통과.
- 경로 회귀 3건 추가, 실행기 전체 11/11 및 변경 스크립트 lint 통과.
- 일반 호스트에서 LOCALAPPDATA를 존재하지 않는 경로로 바꾼 **해당 프로세스만의 시험**: 실제 시작 CMD가 기존 서버 재사용·HTTPS 준비·USB 연결 완료까지 성공. 전역 환경변수는 변경하지 않음.
- 격리 환경의 HTTP 제어 시험 1건은 loopback fetch 제한으로 실패했고, 일반 호스트에서 재실행해 11건 모두 통과했다. 권한 검사를 우회한 것은 아니다.
- 루트 `pnpm test`는 기존 Node 24.22.1/pnpm 11.25.0과 필수 버전 불일치로 여전히 시작하지 못한다. 이번 패치에서 전체 QA/CSO 재통과나 실기기 UI 확인으로 주장하지 않는다.
- DB 내용·운영 서비스·APK·Android 권한 변경 없음. 기존 미커밋 문서 2개의 해시 유지. 커밋·푸시 없음.

아래는 실행기 최초 구현 때의 기록이다.

- 실행기 회귀 시험 8건, 변경 스크립트 ESLint, `git diff --check` 통과.
- 실제 CMD로 테스트 서버 시작 → 동일 실행기 재사용 → 종료(앱 포트 5개 해제) → 재시작 성공. USB reverse 연결과 HTTPS 로그인 페이지 응답 확인. 마지막에는 화면 확인용 서버를 켜 두었다.
- 독립 코드 리뷰의 종료 실패 처리·검증 불가 Metro 재사용 지적 2건을 보완했고 재리뷰에서 추가 지적 없음.
- Windows의 localhost IPv6 선택 때문에 발생한 첫 신규 Metro 준비 실패를 재현했고, 기존 정상 실행과 같은 IPv4 우선 옵션으로 수정 후 기동 성공.
- 정식 QA는 기존 미커밋 문서가 있어 깨끗한 작업 트리 조건을 충족하지 못했다. 임의 커밋·보관은 하지 않았다.
- 루트 `pnpm test`는 중첩 실행이 Node 24.22.1/pnpm 11.25.0을 선택해 저장소 필수 버전(22.15.1/11.9.0) 검사에서 중단됐다. 전체 앱 회귀 성공이라는 뜻이 아니다. 실행기는 검증한 Node 22.15.1을 직접 사용한다.
- CSO는 제한 경로 스냅샷 생성까지 진행 후 시간 예산 내 감사가 완료되지 않았다. helper 결과는 partial, 앱 모델·공격 표면·실행기 보안 영역은 미평가다. 보안 통과나 취약점 없음으로 해석하지 않는다.
- gstack 종료 기록 helper는 통계·아티팩트 전송 경로가 포함될 수 있어 안전 검토에서 실행이 차단됐다. 통계 전송 미동의 방침을 유지하고 우회 실행하지 않았다. 기능 검증 결과는 이 문서와 Notion에 별도로 기록한다.
- 이번 작업은 사용자의 휴대폰 화면 조작, 알림 수집, 실제 계정 로그인, APK 설치, 운영 DB 변경, 커밋·푸시를 수행하지 않는다.
