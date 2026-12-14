import {
  UpdateTransactionInputSchema,
  type Account,
  type Category,
  type Transaction,
  type UpdateTransactionInput,
} from "@account-book/contracts";
import { ClientError, errorMessage } from "../api/client-error";
import { categoryChoices } from "../ledger/category-label";

export type TransactionEditDraft = {
  accountId: string | null;
  categoryId: string | null;
  counterpartyName: string;
  memo: string;
};
export type TransactionEditChoices = { accounts: Account[]; categories: Category[] };

/** @param row 조회한 거래 snapshot. 원본과 별개인 입력값을 만들어 취소 시 원본을 보존한다. */
export function transactionEditDraft(row: Transaction): TransactionEditDraft {
  return { accountId: row.accountId, categoryId: row.categoryId,
    counterpartyName: row.counterpartyName ?? "", memo: row.memo ?? "" };
}

/** @param row 원본 거래 @param draft 현재 입력. 생략=유지, null=해제로 변경 필드만 만든다. */
function changedFields(row: Transaction, draft: TransactionEditDraft) {
  const input: UpdateTransactionInput = { expectedVersion: row.version };
  if (draft.accountId !== row.accountId) input.accountId = draft.accountId;
  if (draft.categoryId !== row.categoryId) input.categoryId = draft.categoryId;
  const memo = draft.memo.trim() || null;
  if (hasCounterpartyEdit(row, draft)) input.counterpartyName = draft.counterpartyName.trim() || null;
  if (memo !== (row.memo?.trim() || null)) input.memo = memo;
  return input;
}

export function hasCounterpartyEdit(row: Transaction, draft: TransactionEditDraft): boolean {
  return draft.counterpartyName.trim() !== (row.counterpartyName ?? "").trim();
}

/** 검증된 PATCH에 들어 있는 필드만 보여 준다. 계좌·카테고리 ID는 표시명으로 바꾼다. */
export function transactionEditPreview(row: Transaction, input: UpdateTransactionInput, choices: TransactionEditChoices): string[] {
  const lines: string[] = [];
  const reference = (items: { id: string; name: string }[], id: string | null, empty: string) =>
    id ? items.find(item => item.id === id)?.name ?? "목록에 없는 항목" : empty;
  if (input.counterpartyName !== undefined)
    lines.push(`거래 상대명: ${row.counterpartyName ?? "미확인"} → ${input.counterpartyName ?? "미확인"}`);
  if (input.accountId !== undefined)
    lines.push(`계좌: ${reference(choices.accounts, row.accountId, "미지정")} → ${reference(choices.accounts, input.accountId, "미지정")}`);
  if (input.categoryId !== undefined) {
    const categories = categoryChoices(choices.categories);
    lines.push(`카테고리: ${reference(categories, row.categoryId, "미분류")} → ${reference(categories, input.categoryId, "미분류")}`);
  }
  if (input.memo !== undefined) lines.push(`메모: ${row.memo ?? "없음"} → ${input.memo ?? "없음"}`);
  return lines;
}

/** @param row 원본 @param draft 현재 입력. 공백 정규화 후 실제 변경이 있는지 확인한다. */
export function hasTransactionEdits(row: Transaction, draft: TransactionEditDraft): boolean {
  return Object.keys(changedFields(row, draft)).length > 1;
}

/** @param row 조회 당시 버전 @param draft 입력 @param choices 현재 계정의 활성 선택 목록.
 * 새 참조만 검사하므로 보관된 기존 항목을 메모 편집만으로 지우지 않는다. 서버가 소유권/버전을 최종 검사한다. */
export function buildTransactionEdit(row: Transaction, draft: TransactionEditDraft,
  choices: TransactionEditChoices): UpdateTransactionInput | null {
  if (row.kind !== "income" && row.kind !== "expense") throw new ClientError("LEDGER_VALIDATION_FAILED");
  const input = changedFields(row, draft);
  if (Object.keys(input).length === 1) return null;
  if (input.accountId && !choices.accounts.some(account => account.id === input.accountId && account.archivedAt === null)) {
    throw new ClientError("LEDGER_ACCOUNT_UNAVAILABLE");
  }
  if (input.categoryId && !choices.categories.some(category => category.id === input.categoryId && category.archivedAt === null && category.kind === row.kind)) {
    throw new ClientError("LEDGER_CATEGORY_UNAVAILABLE");
  }
  const parsed = UpdateTransactionInputSchema.safeParse(input);
  if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
  return parsed.data;
}

/** @param choices 활성 목록 @param currentId 원래 참조 @param noneLabel 미지정 문구.
 * 조회되지 않은 기존 항목은 보관/삭제 여부를 추측하지 않고 유지 선택지로 표시한다. */
export function editChoiceOptions(choices: { id: string; name: string }[], currentId: string | null, noneLabel: string) {
  return [{ id: null, name: noneLabel }, ...choices,
    ...(currentId && !choices.some(choice => choice.id === currentId)
      ? [{ id: currentId, name: "현재 지정된 항목 (목록에 없음 · 유지 가능)" }] : [])];
}

/** @param cause 정제된 요청 오류. 결과 불명/충돌은 자동 재전송하지 않고 목록 재조회를 요구한다. */
export function transactionEditFailure(cause: unknown): { message: string; mustReload: boolean } {
  if (cause instanceof ClientError) {
    if (cause.code === "LEDGER_VERSION_CONFLICT") return { mustReload: true, message: "다른 곳에서 이 거래를 수정했어요. 목록에서 최신 내역을 확인한 뒤 다시 열어 주세요." };
    if (cause.code === "LEDGER_NOT_FOUND") return { mustReload: true, message: "거래 또는 선택 항목을 찾을 수 없어요. 목록을 새로 확인해 주세요." };
    if (cause.code === "LEDGER_ACCOUNT_UNAVAILABLE" || cause.code === "LEDGER_CATEGORY_UNAVAILABLE") {
      return { mustReload: false, message: "선택한 계좌나 카테고리를 사용할 수 없어요. 선택 목록을 새로 불러온 뒤 다시 골라 주세요." };
    }
    if (cause.code === "LEDGER_VALIDATION_FAILED") return { mustReload: false, message: "입력을 확인해 주세요. 거래 상대명은 200자, 메모는 500자까지 입력할 수 있어요." };
    if (cause.code === "AUTH_RATE_LIMITED") return { mustReload: false, message: errorMessage(cause) };
  }
  return { mustReload: true, message: `${errorMessage(cause)} 저장됐을 수도 있으니 목록을 확인한 뒤 다시 열어 주세요.` };
}
