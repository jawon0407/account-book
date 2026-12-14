import type { Category } from "@account-book/contracts";
/** 계층은 표시명으로만 조합한다. 저장·선택에는 이름 대신 원래 UUID를 사용한다. */
export function categoryChoices(rows: readonly Category[]) {
  return rows.map(row=>({ ...row, name: row.parentId
    ? `${rows.find(parent=>parent.id===row.parentId)?.name ?? "상위 분류"} / ${row.name}` : row.name }));
}
