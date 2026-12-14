# PC 연결 거래 삭제·휴지통 복구

2026-11-11. [4–8 실행 계획](../superpowers/plans/2026-11-11-ledger-completion-4-8.md)의 PC 기존 거래 관리 보완이다. 새 거래 생성 기능은 추가하지 않는다. 서버·DB·공유 계약은 이 작업에서 변경하지 않았다.

## 화면과 데이터 흐름

1. PC 거래 내역에서 삭제를 선택하면 `POST /api/transaction-trash/preview`로 현재 삭제 범위를 읽는다.
2. 선택 거래와 현재 조회한 거래의 ID·version을 서버 범위와 대조한다. 구매는 해당 구매의 지출·환불 전체, 이체는 연결된 두 거래가 대상이다.
3. 대상 상세가 부족하면 사용자가 **삭제 대상 상세 더 불러오기**를 눌러 기존 거래 목록을 최대 100건씩 한 페이지 조회한다. cursor는 기존 거래 목록 계약만 사용하며, 자동으로 전체 장부를 순회하지 않는다. 필요한 대상 스냅샷만 확인 화면에 보관한다.
4. 모든 ID·version과 삭제 전 상태가 일치해야 **위의 전체 삭제 범위를 확인했어요**를 선택할 수 있다. 그 뒤 **삭제하기**를 눌렀을 때만 처음 확인한 preview를 그대로 `POST /api/transaction-trash`에 보낸다.
5. 휴지통(`/app/transaction-trash`)은 삭제 시각·서버가 반환한 복구 기한·거래 수를 한 페이지씩 표시한다. **복구 범위 확인**을 눌러 해당 묶음 상세를 조회하고 목록에서 본 버전과 같은지 확인한다. 상세의 전체 거래 확인 → **전체 묶음 복구** 순서로 `POST /api/transaction-trash/:id/restore`를 호출한다.

거래 날짜를 구매/환불 날짜 중 하나로 맞추거나 새 원장 ID를 만들지 않는다. 복구 요청은 배치 ID와 읽었던 `expectedVersion`만 전송하며, 전체 묶음의 유효성은 서버가 다시 검사한다.

## 실패와 계정 경계

- 거래가 누락되거나 버전이 달라졌거나 이미 삭제됐다면 삭제를 막는다. 끝까지 조회해도 전체 범위를 증명하지 못하면 닫고 최신 목록에서 다시 시작해야 한다. 반복 cursor도 실패로 처리한다.
- 서버가 409를 반환하면 확인한 거래와 체크 상태를 유지하고 변경 버튼을 잠근다. 최신 버전으로 자동 덮어쓰기하지 않는다.
- 삭제/복구 응답이 유실되면 성공 여부를 단정하지 않고 같은 변경을 자동 재전송하지 않는다. 닫고 서버 목록을 다시 조회한다.
- 요청에는 현재 화면 사용자 결속 헤더와 CSRF를 적용한다. 인증 만료는 기존 private QueryClient 경계로 전달하며 사용자 변경 시 화면·선택 상태·캐시는 기존 session 경계에서 교체된다.
- 성공 또는 불확실 결과 확인 후 거래·계좌 잔액·통계·휴지통의 사용자 전용 query를 무효화한다. 다른 사용자 키를 사용하지 않는다.
- 복구 기한은 서버 응답 `restoreUntil`을 UTC로 표시한다. 클라이언트 시계로 복구 가능 여부를 확정하지 않는다. 화면을 연 뒤 만료된 요청은 서버가 거부할 수 있다.
- 30일은 복원 허용 기간이다. 기간 경과, 휴지통에서 사라짐, 복구 불가는 물리 purge나 백업 제거 완료를 뜻하지 않는다.

## 파일

| 경로 | 역할 |
| --- | --- |
| [ledger/api.ts](../../apps/web/src/features/ledger/api.ts) | 기존 trash 네 API의 strict 입력/출력, 사용자 결속, CSRF, 재시도 금지 |
| [transaction-delete-form.tsx](../../apps/web/src/features/ledger/transactions/transaction-delete-form.tsx) | preview와 snapshot 완전성 검사, 사용자 요청 단위 상세 조회, 삭제 확인 |
| [transaction-page.tsx](../../apps/web/src/features/ledger/transactions/transaction-page.tsx) | 기존 단일 삭제 버튼을 묶음 삭제 경로에 연결 |
| [transaction-trash-page.tsx](../../apps/web/src/features/ledger/transaction-trash-page.tsx) | 휴지통 목록과 전체 복구 확인 |
| [휴지통 page](../../apps/web/src/app/app/transaction-trash/page.tsx), [shell.tsx](../../apps/web/src/features/ledger/shell.tsx) | 인증된 페이지 및 내비게이션 |
| [transaction-trash.test.tsx](../../apps/web/src/features/ledger/transaction-trash.test.tsx) | 범위 누락/경쟁 변경/반복 cursor, 복구·응답 유실·계정 전환 회귀 |
| [parity-api.test.ts](../../apps/web/src/features/ledger/parity-api.test.ts), [transaction-changes.test.tsx](../../apps/web/src/features/ledger/transactions/transaction-changes.test.tsx) | 전송 계약과 기존 변경 화면 회귀 |
| [PC parity E2E](../../tests/e2e/core/pc-parity.spec.ts), [거래 변경 E2E](../../tests/e2e/core/transaction-changes.spec.ts) | 실제 BFF를 통한 구매 묶음 삭제/복구 시나리오 및 기존 삭제 전송 경로 갱신 |

## 승인 후 보완한 목록 한도

후속 리뷰의 세 수정 사항을 사용자가 승인한 뒤 이체·구매·휴지통에 공용 페이지 계약을 연결했다. 기본 20건, 최대 50건이며 `cursor`는 마지막으로 반환한 UUID다. 서버는 사용자 조건과 UUID 오름차순 `LIMIT limit+1`로 요약만 읽고 `items/nextCursor`를 반환한다. 최신 삭제 시각순은 아니며, 이전 UUID 위치에 새로 추가된 기록은 새로고침하여 확인한다.

전체 거래·환불 배분을 목록마다 확장하던 서버 `Promise.all`을 제거했다. 목록은 ID·버전·건수 등 요약만 반환하고, 사용자가 선택한 항목의 `GET /transfer-links/:id`, `GET /purchase-groups/:id`, `GET /transaction-trash/:id`에서 상세를 읽는다. PC는 매번 한 페이지를 교체하고 이전/다음 버튼을 제공한다. 미리 가져오기·자동 다음 페이지 순회·전체 목록 누적은 없다. 반복 cursor, 상세 버전 변경, 상세 조회 실패는 확인/복구를 막는다.

모바일도 탭별 목록·로딩·오류·페이지 이력을 분리했다. 휴지통 조회 실패나 계좌 이름 조회 실패가 정상 이체·구매 탭을 잠그지 않는다. 특정 거래에서 진입할 때만 이체/구매 목록에 `transactionId` 필터를 보낸다. 해당 거래의 삭제 상세가 부족하면 preview가 지정한 관계 상세 한 건만 읽어 보완하고, 기존 화면의 오래된 버전을 자동 교체하지 않는다. 기기 시계에 의한 복구 차단은 제거하고 서버 기한을 표시한다.

최대 구매 상세(100거래·500배분 및 JSON 이스케이프가 긴 문자열)가 1 MiB 아래이고 최대 50개 요약 페이지가 64 KiB 아래임을 계약 시험에서 확인했다. 실제 DB의 keyset/RLS/동시 삭제·복구 및 Playwright 검증은 메인 작업자의 직렬 통합 검사 대상이다. 이 단위시험만으로 실제 대량 DB 성능이나 출시 준비 완료를 주장하지 않는다.

추가 변경 경계: `packages/contracts/src/ledger-relations.ts`, API의 `ledger-relations.repository.ts`·controller·`relation-list.ts`, BFF `financial-operations.ts`·`operations.ts`와 web/native 상세 route 6개, 모바일 `native-financial-client.ts`·`session-manager.ts`·`relations-model.ts`·관계/삭제 화면. DB schema·migration·실제 런타임 설정은 이 보완에서 바꾸지 않았다.

## 검증 범위

- 페이지 조회 보완 후 전체 작업공간 TypeScript 검사(`pnpm -r typecheck`, 7개 프로젝트)가 통과했다. contracts·database·API·mobile·web·DB tests·E2E tests를 포함한다.
- 삭제/복구 최초 장부 단위시험은 20개 파일, 104건 통과했다. 첫 실행은 19개 파일 103건 통과 후 OneDrive의 jsdom 파일 잠금(`EBUSY`)으로 실패했고, 동일 범위를 재실행하여 통과한 기록이다.
- 페이지 조회 보완 후: 관계 계약 5건, API 목록 9건, 모바일 관계 모델/전송 25건 통과. 웹 장부 전체와 페이지 query 경계는 21개 파일, 110건 통과했다 (`vitest run src/features/ledger src/server/core/financial-pagination.test.ts --maxWorkers=1`, 51.92초).
- 변경한 웹·E2E 파일의 ESLint 검사도 통과했다.
- DB 및 실제 브라우저 재실행은 하지 않았다. 메인 작업자의 모바일 검증이 같은 로컬 DB를 사용 중이다.
- 기존 E2E의 9/11 결과는 이 삭제·복구 변경 이전 결과다. 새 구매 묶음 복구 시나리오와 POST 삭제 경로는 작성/타입 확인만으로 실제 성공했다고 기록하지 않는다.
- commit·push·운영 DB 변경은 하지 않았다. 사용자 지시에 따라 기능 구현 후 검사를 묶어 실행했으며 TDD red→green 증거로 주장하지 않는다.

React 스킬의 지침에 따라 조회를 필요한 화면에 한정하고, 렌더링에서 계산할 수 있는 완전성 상태는 파생값으로 유지했다. 화면 확인은 기존 dialog·피드백·명시적 확인 제어를 재사용한다.
