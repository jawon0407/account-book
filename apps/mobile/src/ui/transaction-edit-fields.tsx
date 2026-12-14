import type { Transaction } from "@account-book/contracts";
import { ChoiceField, Field } from "./form-controls";
import { categoryChoices } from "../ledger/category-label";
import { editChoiceOptions, type TransactionEditChoices, type TransactionEditDraft } from "./transaction-edit-model";

/** @param row 원본 @param draft 입력 @param choices 본인 선택 목록 @param locked 조회/저장 잠금 @param edit 입력 변경. */
export function TransactionEditFields({ row, draft, choices, locked, edit }: {
  row: Transaction; draft: TransactionEditDraft; choices: TransactionEditChoices;
  locked: boolean; edit(patch: Partial<TransactionEditDraft>): void;
}) {
  return <>
    <ChoiceField label="계좌" value={draft.accountId} disabled={locked}
      options={editChoiceOptions(choices.accounts.filter(account => account.archivedAt === null), row.accountId, "계좌 미지정")}
      onChange={accountId => edit({ accountId })} />
    <ChoiceField label="카테고리" value={draft.categoryId} disabled={locked}
      options={editChoiceOptions(categoryChoices(choices.categories).filter(category => category.archivedAt === null && category.kind === row.kind), row.categoryId, "미분류")}
      onChange={categoryId => edit({ categoryId })} />
    <Field label="거래 상대명" hint="알림에 표시된 사람·가게·기관 이름이에요. 비워 두어도 돼요."
      value={draft.counterpartyName} maxLength={200} editable={!locked}
      onChangeText={counterpartyName => edit({ counterpartyName })} />
    <Field label="메모" hint="이 거래에만 남길 내용 (선택)" multiline
      value={draft.memo} maxLength={500} editable={!locked}
      onChangeText={memo => edit({ memo })} />
  </>;
}
