# Native tab readiness Implementation Plan

> For agentic workers: apply the subagent-driven-development or executing-plans workflow; verify each task with focused regressions before integration.

**Goal:** 홈·장부·분석·내 정보 첫 콘텐츠를 한 번에 공개하고 짧은 재방문에서 중복 요청을 없앤다.

**Architecture:** 세션 객체별 단기 메모리와 진행 중 요청 병합. 장부는 기존 목록 상태 및 커서를 보존한다. 모든 탭은 동일한 즉시 표시 컴포넌트를 사용한다. **Tech Stack:** React Native, TypeScript, Vitest.

**Spec:** [합의한 동작](../specs/2026-12-04-native-tab-readiness-design.md). 사용자가 준비 결과 재사용을 선택했다. 신규 HTML SSR/서버 권한 변경/검색 버튼 위치 변경은 하지 않는다.

## Global Constraints

재방문 유효 기간 30초, 준비 중 첫 렌더에 즉시 원(0ms), 원형 차트 300ms. 세션과 쓰기 경계에서 캐시 폐기. 금액에는 임시 0을 표시하지 않는다.

## Review Focus

1. 로그인 변경/재검증 뒤 이전 계정 결과 없음.
2. 오래된 비동기 결과가 무효화된 화면을 덮지 않음.
3. 지원되지 않는 합계나 비어 있는 내역에서 무한 로딩 없음.
4. 실패·재시도, 빠른 이탈과 다음 페이지 읽기 구분.
5. 축소 모션, 일반 재렌더, 데이터가 비는 기간 전환.

- [x] 준비 저장소 및 즉시 원: 병합·만료·무효화·0ms 경계와 언마운트 테스트 → 구현 → 다시 실행.
- [x] 홈·내 정보·분석: 세션/기간에 맞는 첫 콘텐츠와 실패·재시도 경로, 장부 시간대 준비 경계. 동일 합성 조건의 첫 조회 및 재방문 요청 수 대조.
- [x] 장부: 첫 페이지/옵션/지원되는 합계 게이트, 유효 재방문·변경 시 재검증, 영수증 및 더보기 보존.
- [x] 원형 차트: 시계 방향 300ms·모션 감소·불필요한 재시작 방지. 기존 범례·금액 접근성 유지.
- [x] 통합: 모바일 전체 테스트·타입 검사, 합성 APK·실기기 가능 범위 확인, 기획전략/PM 및 Notion 인계.
