# 12/03 사용자 후편집 시안과 Android 대조

기준은 [같은 파일의 현행 Main Page](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=39-452)와 표시 중인 인증·거래 달력 보드다. 이전 검수 APK나 숨겨진 프레임은 현재 소스의 대조 근거로 사용하지 않았다. Figma 원본은 변경하지 않았다.

| 대상 | Figma 기준 및 Android 반영 |
| --- | --- |
| [홈 지출](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=2-2) · [홈 수입](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=132-3066) | 386 너비 시안, 좌우 18, 상단 28, 섹션 사이 32, 프로필 지름 70. 전월 비교 막대는 지출 50, 수입 48. 실제 거래 집계 및 사용자 사진을 유지한다. |
| [거래 내역](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=2-49) · [분류 선택](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=179-3016) | 타이틀과 월 이동을 같은 줄에 배치했다. 월 합계 65, 날짜 헤더 56, 거래 행 64를 기준으로 하며 긴 내용·사용자 글자 설정은 허용한다. 계좌/분류 필터 및 탭 재진입 동작은 보존했다. |
| [거래 달력 및 날짜 상세](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=50-1223) | 현재 표시된 세 날짜 상세 상태(거래 있음 두 상태, 없음 한 상태)를 기준으로 월 이동·72 높이의 주 행·선택일·하단 탭 위 상세 시트를 맞췄다. |
| [소비 분석](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=2-99) · [분류 펼침](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=96-1534) | 왼쪽 요약, 오른쪽 지름 154 원형 차트. 연월 타이틀 22, 좌우 화살표 22, 기간 선택 외형 52×35. 분류 목록과 펼침 내역 열을 맞추고, 실제 기간 필터 및 상세 거래를 보존했다. |
| [내 정보](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=2-153) · [동의](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=2-199) | 내 정보 카드 높이 120, 이미지/대체 이니셜 지름 70, 메뉴 행 61. 닉네임·확인된 이메일 및 동의 안내는 실제 계정·권한 상태 기준이다. |
| [인증 보드](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=119-826) · [스플래시](https://www.figma.com/design/TcwYWcca5tRPlr06tfI6e7/?node-id=8-603) | 로그인·가입·이메일 대기·복구·완료 및 입력 오류 예시 대조. 인증의 기준 좌우 여백 24, 시작 28, 하단 42. 스플래시 로고의 기존 앱 치수 282×94는 시안과 같아 유지했다. |

## 수치가 의미하는 것

Figma의 프레임 좌표는 Android 기본 글자 배율에서의 논리 치수(dp, 글자 크기는 sp) 기준이다. 새로 대조한 글자는 시안 수치에 기존 플랫폼 보정을 다시 더하지 않는다. 운영체제/앱의 글자 크기, 화면 폭, 시스템 안전 영역 및 터치 영역은 유지한다. 과거 시안의 예시 금액·사용자 정보·메일 여부를 하드코딩하지 않으며, 프로필·혜택 데이터 수집 정책도 변경하지 않았다.

## 실기기로 확인할 부분

같은 APK에서 홈 두 상태의 막대 끝과 프로필, 달력 날짜 시트의 하단 탭 간격, 분석 접힘/펼침, 인증 입력 오류, 스플래시의 첫 화면을 확인한다. 기본 배율로 먼저 보고 큰 글자·긴 금액은 별도로 본다. 선택된 날짜의 연한 배경 `#ECF0FF`에 지출색 `#DA3535`는 약 4.07:1로 작은 글자 4.5:1에 미달한다. 이는 시안 기준으로 남겨둔 제약이다.
