import {
  CreatePurchaseGroupInputSchema,
  CreateTransferLinkInputSchema,
  type PurchaseGroup,
  type Transaction,
  type TransactionTrashPreview,
  type RefundAllocation,
  type TransferLinkList,
  type PurchaseGroupList,
  type TransactionTrashList,
  type RelationListQuery,
  type TrashListQuery,
} from "@account-book/contracts";
import { ClientError, errorMessage } from "../api/client-error";
import type { SessionState } from "../auth/session-manager";

/** A fixed user-facing validation message, never a server exception. */
export class RelationDraftError extends Error {}
export type RelationTab = "transfers" | "purchases" | "trash";
type RelationLists = {
  transfers: TransferLinkList;
  purchases: PurchaseGroupList;
  trash: TransactionTrashList;
};
type TabState<T> = {
  data: T | null;
  busy: boolean;
  error: string;
  cursors: Array<string | undefined>;
};
type RelationPagesState = { [K in RelationTab]: TabState<RelationLists[K]> };
type PageReader = {
  transfers(query: RelationListQuery): Promise<TransferLinkList>;
  purchases(query: RelationListQuery): Promise<PurchaseGroupList>;
  trash(query: TrashListQuery): Promise<TransactionTrashList>;
};
function emptyPages(): RelationPagesState {
  return {
    transfers: { data: null, busy: false, error: "", cursors: [undefined] },
    purchases: { data: null, busy: false, error: "", cursors: [undefined] },
    trash: { data: null, busy: false, error: "", cursors: [undefined] },
  };
}
/** Each tab owns one bounded page and an independent failure. No Promise.all gate or automatic page loop. */
export class RelationPages {
  private state = emptyPages();
  private generation = 0;
  private readonly listeners = new Set<() => void>();
  constructor(
    private readonly reader: PageReader,
    private readonly transactionId?: string,
  ) {}
  public snapshot = () => this.state;
  public subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish() {
    for (const listener of this.listeners) listener();
  }
  public reset() {
    this.generation++;
    this.state = emptyPages();
    this.publish();
  }
  public async load(
    tab: RelationTab,
    direction: "refresh" | "next" | "previous" = "refresh",
  ) {
    const current = this.state[tab];
    if (current.busy) return;
    const next = current.data?.nextCursor;
    if (direction === "next" && (!next || current.cursors.includes(next)))
      return;
    if (direction === "previous" && current.cursors.length < 2) return;
    const cursors =
      direction === "next"
        ? [...current.cursors, next!]
        : direction === "previous"
          ? current.cursors.slice(0, -1)
          : [undefined];
    const cursor = cursors.at(-1),
      generation = this.generation;
    this.state = {
      ...this.state,
      [tab]: { ...current, busy: true, error: "" },
    };
    this.publish();
    try {
      const query = {
        limit: 20,
        ...(cursor ? { cursor } : {}),
        ...(tab !== "trash" && this.transactionId
          ? { transactionId: this.transactionId }
          : {}),
      };
      const data = await this.reader[tab](query);
      if (generation !== this.generation) return;
      const error =
        data.nextCursor && cursors.includes(data.nextCursor)
          ? "페이지 정보가 반복됐어요. 현재 목록을 다시 불러와 주세요."
          : "";
      this.state = {
        ...this.state,
        [tab]: { data, busy: false, error, cursors },
      };
    } catch (cause) {
      if (generation !== this.generation) return;
      this.state = {
        ...this.state,
        [tab]: { ...current, busy: false, error: errorMessage(cause) },
      };
    }
    this.publish();
  }
}
/** @param opened Session when a confirmation/draft opened. @param current Session immediately before dispatch. Old callbacks never send A's IDs using B's credentials. */
export function relationSessionMatches(
  opened: SessionState,
  current: SessionState,
) {
  return (
    opened.status === "ready" &&
    current.status === "ready" &&
    opened.userId === current.userId
  );
}
export type AllocationDraft = {
  expenseTransactionId: string | null;
  incomeTransactionId: string | null;
  amount: string;
  component: RefundAllocation["component"];
};
/** @param amount Exact aggregate, which may exceed a single transaction's safe-number limit. */
export function relationWon(amount: bigint) {
  return `${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}원`;
}
/** @param rows Selected real movements. @param drafts In-progress allocations. Invalid amounts are explicitly pending, never silently counted as complete. */
export function purchaseDraftTotals(
  rows: Transaction[],
  drafts: AllocationDraft[],
) {
  const spent = rows
    .filter((row) => row.kind === "expense")
    .reduce((sum, row) => sum + BigInt(row.amountKrw), 0n);
  let allocated = 0n,
    incomplete = false;
  const memberKinds = new Map(rows.map((row) => [row.id, row.kind]));
  const byIncome = new Map<string, bigint>();
  for (const draft of drafts) {
    try {
      const amount = BigInt(relationAmount(draft.amount));
      allocated += amount;
      if (!draft.expenseTransactionId || memberKinds.get(draft.expenseTransactionId) !== "expense")
        incomplete = true;
      if (draft.incomeTransactionId && memberKinds.get(draft.incomeTransactionId) === "income")
        byIncome.set(
          draft.incomeTransactionId,
          (byIncome.get(draft.incomeTransactionId) ?? 0n) + amount,
        );
      else incomplete = true;
    } catch {
      incomplete = true;
    }
  }
  return {
    spent,
    allocated,
    incomplete,
    incomes: rows
      .filter((row) => row.kind === "income")
      .map((row) => ({
        id: row.id,
        amount: BigInt(row.amountKrw),
        allocated: byIncome.get(row.id) ?? 0n,
        remaining: BigInt(row.amountKrw) - (byIncome.get(row.id) ?? 0n),
      })),
  };
}
/** @param rows User-confirmed transaction snapshots. */
export function relationVersions(rows: readonly Transaction[]) {
  return rows.map((row) => ({ id: row.id, expectedVersion: row.version }));
}
/** @param raw Whole won amount without grouping separators. @returns An exact safe integer. */
export function relationAmount(raw: string) {
  if (!/^[0-9]{1,16}$/u.test(raw.trim()))
    throw new RelationDraftError("금액은 1원 이상 정수로 입력해 주세요.");
  const value = BigInt(raw.trim());
  if (value < 1n || value > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RelationDraftError("입력할 수 있는 금액 범위를 확인해 주세요.");
  return Number(value);
}
/** @param expense Existing withdrawal. @param income Existing deposit. @param principal Whole-won principal draft. */
export function transferDraftInput(
  expense: Transaction | null,
  income: Transaction | null,
  principal: string,
) {
  if (!expense || !income)
    throw new RelationDraftError(
      "기존 지출과 입금을 각각 한 건 선택해 주세요.",
    );
  if (expense.kind !== "expense" || income.kind !== "income")
    throw new RelationDraftError(
      "출금은 지출, 입금은 수입 거래를 선택해 주세요.",
    );
  if (
    !expense.accountId ||
    !income.accountId ||
    expense.accountId === income.accountId
  )
    throw new RelationDraftError(
      "내 계좌 두 개가 서로 다르게 지정된 거래만 연결할 수 있어요. 거래 편집에서 계좌를 먼저 확인해 주세요.",
    );
  const principalKrw = relationAmount(principal);
  if (income.amountKrw !== principalKrw || expense.amountKrw < principalKrw)
    throw new RelationDraftError(
      "원금은 실제 입금액과 같고 실제 지출액 이하여야 해요.",
    );
  return CreateTransferLinkInputSchema.parse({
    expense: relationVersions([expense])[0],
    income: relationVersions([income])[0],
    principalKrw,
  });
}
/** @param title Purchase label. @param rows Complete selected membership. @param drafts N:M splits. @param approved Explicit excess consent. */
export function purchaseDraftInput(
  title: string,
  rows: Transaction[],
  drafts: AllocationDraft[],
  approved: boolean,
) {
  if (rows.length > 100)
    throw new RelationDraftError(
      "한 구매에는 지출과 입금을 합쳐 최대 100건까지 연결할 수 있어요.",
    );
  if (!title.trim() || title.trim().length > 100)
    throw new RelationDraftError("구매 이름은 1~100자로 입력해 주세요.");
  if (!rows.some((row) => row.kind === "expense"))
    throw new RelationDraftError(
      "원래 지출을 한 건 이상 선택해 주세요. 아직 기록하지 않았다면 입금은 그대로 두고 지출을 먼저 기록해 주세요.",
    );
  const allocations = drafts.map((draft) => {
    const expense = rows.find((row) => row.id === draft.expenseTransactionId),
      income = rows.find((row) => row.id === draft.incomeTransactionId);
    if (expense?.kind !== "expense" || income?.kind !== "income")
      throw new RelationDraftError(
        "각 환불 배분의 원지출과 실제 입금을 선택해 주세요.",
      );
    return {
      expenseTransactionId: expense.id,
      incomeTransactionId: income.id,
      amountKrw: relationAmount(draft.amount),
      component: draft.component ?? null,
    };
  });
  const perIncome = new Map<string, bigint>();
  for (const item of allocations)
    perIncome.set(
      item.incomeTransactionId,
      (perIncome.get(item.incomeTransactionId) ?? 0n) + BigInt(item.amountKrw),
    );
  for (const [id, amount] of perIncome)
    if (amount > BigInt(rows.find((row) => row.id === id)!.amountKrw))
      throw new RelationDraftError(
        "같은 입금의 배분 합계가 실제 입금액을 넘어요. 배분 금액을 확인해 주세요.",
      );
  const spent = rows
    .filter((row) => row.kind === "expense")
    .reduce((sum, row) => sum + BigInt(row.amountKrw), 0n);
  const refunded = [...perIncome.values()].reduce(
    (sum, amount) => sum + amount,
    0n,
  );
  if (refunded > spent && !approved)
    throw new RelationDraftError(
      "원지출보다 환불 배분이 커요. 초과 보상임을 확인한 뒤 저장해 주세요.",
    );
  const parsed = CreatePurchaseGroupInputSchema.safeParse({
    title,
    transactions: relationVersions(rows),
    allocations,
    excessCompensationConfirmed: approved,
  });
  if (!parsed.success)
    throw new RelationDraftError(
      "같은 지출·입금·구분 배분은 하나로 합치고, 선택 범위와 금액을 확인해 주세요.",
    );
  return parsed.data;
}
/** @param group Saved purchase. @returns Editable split strings without changing precision. */
export function purchaseAllocationDrafts(
  group?: PurchaseGroup,
): AllocationDraft[] {
  return (
    group?.allocations.map((item) => ({
      expenseTransactionId: item.expenseTransactionId,
      incomeTransactionId: item.incomeTransactionId,
      amount: String(item.amountKrw),
      component: item.component ?? null,
    })) ?? []
  );
}
/** @param preview Server-approved scope. @param snapshots Displayed real transactions. @returns No partial scope or stale amounts may be presented as a complete deletion preview. */
export function exactPreviewTransactions(
  preview: TransactionTrashPreview,
  snapshots: Transaction[],
) {
  const rows = preview.transactions.map((ref) =>
    snapshots.find(
      (row) =>
        row.id === ref.id &&
        row.version === ref.expectedVersion &&
        row.deletedAt === null,
    ),
  );
  if (rows.some((row) => !row))
    throw new RelationDraftError(
      "거래나 연결 범위가 바뀌었어요. 목록을 다시 불러온 뒤 삭제 범위를 확인해 주세요.",
    );
  return rows as Transaction[];
}
/** Fill missing members with one selected-relation detail read; never scan every relation or silently replace an old displayed version. */
export async function completeRelationPreview(
  preview: TransactionTrashPreview,
  snapshots: Transaction[],
  read: {
    transfer(
      id: string,
    ): Promise<{ id: string; version: number; transactions: Transaction[] }>;
    purchase(
      id: string,
    ): Promise<{ id: string; version: number; transactions: Transaction[] }>;
  },
) {
  if (
    preview.transactions.every((ref) =>
      snapshots.some((row) => row.id === ref.id),
    )
  )
    return exactPreviewTransactions(preview, snapshots);
  if (!preview.relation) return exactPreviewTransactions(preview, snapshots);
  const relation = preview.relation;
  const detail = await (relation.kind === "transfer"
    ? read.transfer(relation.id)
    : read.purchase(relation.id));
  if (detail.id !== relation.id || detail.version !== relation.expectedVersion)
    throw new RelationDraftError(
      "연결이 바뀌었어요. 목록을 다시 불러온 뒤 삭제 범위를 확인해 주세요.",
    );
  return exactPreviewTransactions(preview, [
    ...snapshots,
    ...detail.transactions.filter(
      (row) => !snapshots.some((existing) => existing.id === row.id),
    ),
  ]);
}
/** @param cause Rejected command. @returns Draft preservation and explicit reload guidance. */
export function relationFailure(cause: unknown) {
  if (cause instanceof RelationDraftError)
    return { message: cause.message, blocked: false };
  if (cause instanceof ClientError && cause.status === 409)
    return {
      message:
        "다른 화면에서 거래·연결을 바꿨거나 복구 기한이 지났어요. 입력은 남겨 두었어요. 현재 목록을 확인한 뒤 다시 시작해 주세요.",
      blocked: true,
    };
  if (cause instanceof ClientError && cause.status === 400)
    return {
      message:
        "거래 방향·계좌·배분 금액을 다시 확인해 주세요. 입력은 남겨 두었어요.",
      blocked: false,
    };
  return {
    message: `${errorMessage(cause)} 저장 결과가 불명확할 수 있으니 같은 요청을 바로 다시 보내지 말고 목록부터 확인해 주세요.`,
    blocked: true,
  };
}
