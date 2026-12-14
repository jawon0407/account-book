import { useEffect, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PurchaseGroup, Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import {
  purchaseAllocationDrafts,
  purchaseDraftInput,
  purchaseDraftTotals,
  relationWon,
  relationFailure,
  relationVersions,
  relationSessionMatches,
  transferDraftInput,
  type AllocationDraft,
} from "../ledger/relations-model";
import { Action, ChoiceField, Field, FormPage } from "./form-controls";
import { LedgerRelationsPicker } from "./ledger-relations-picker";
import { transactionLabel } from "./ledger-presentation";
import { common, colors } from "./theme";

/** Existing-ledger editor. Conflicts preserve the draft and never auto-rebase versions or retry a write. */
export function LedgerRelationsEditScreen({
  manager,
  mode,
  initial,
  original,
  excluded,
  accounts,
  onClose,
  onSaved,
}: {
  manager: SessionManager;
  mode: "transfer" | "purchase";
  initial?: Transaction;
  original?: PurchaseGroup;
  excluded: Set<string>;
  accounts: Record<string, string>;
  onClose(): void;
  onSaved(): void;
}) {
  const [members, setMembers] = useState<Transaction[]>(
    original?.transactions ?? (initial ? [initial] : []),
  );
  const [title, setTitle] = useState(original?.title ?? ""),
    [principal, setPrincipal] = useState(
      initial?.kind === "income" ? String(initial.amountKrw) : "",
    );
  const [allocations, setAllocations] = useState<AllocationDraft[]>(() =>
    purchaseAllocationDrafts(original),
  );
  const [approved, setApproved] = useState(
      original?.excessCompensationConfirmed ?? false,
    ),
    [picker, setPicker] = useState<"expense" | "income" | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [blocked, setBlocked] = useState(false);
  const alive = useRef(true),
    pending = useRef(false);
  const [sessionScope] = useState(() => manager.snapshot());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const expenses = members.filter((row) => row.kind === "expense"),
    incomes = members.filter((row) => row.kind === "income");
  function close() {
    if (pending.current) return;
    Alert.alert(
      "입력 화면을 닫을까요?",
      "저장하지 않은 선택과 금액은 사라져요. 저장 결과가 불명확했다면 목록에서 먼저 확인해 주세요.",
      [
        { text: "계속 입력", style: "cancel" },
        { text: "닫고 목록 확인", onPress: onClose },
      ],
    );
  }
  async function save() {
    if (
      !alive.current ||
      pending.current ||
      blocked ||
      !relationSessionMatches(sessionScope, manager.snapshot())
    )
      return;
    try {
      const value =
        mode === "transfer"
          ? transferDraftInput(
              expenses[0] ?? null,
              incomes[0] ?? null,
              principal,
            )
          : purchaseDraftInput(title, members, allocations, approved);
      pending.current = true;
      setBusy(true);
      setError("");
      if ("principalKrw" in value) await manager.createTransferLink(value);
      else if (original)
        await manager.updatePurchaseGroup(original.id, {
          ...value,
          expectedVersion: original.version,
          previousTransactions: relationVersions(original.transactions),
        });
      else await manager.createPurchaseGroup(value);
      if (alive.current) onSaved();
    } catch (cause) {
      if (alive.current) {
        const failure = relationFailure(cause);
        setError(failure.message);
        setBlocked(failure.blocked);
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function editAllocation(index: number, patch: Partial<AllocationDraft>) {
    setAllocations((old) =>
      old.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
    setError("");
  }
  function choiceLabel(row: Transaction) {
    const label = transactionLabel(row);
    return `${row.occurredOn} · ${label.title} · ${label.amount}`;
  }
  const locked = busy || blocked;
  const totals = purchaseDraftTotals(members, allocations);
  return (
    <Modal visible animationType="none" onRequestClose={close}>
      <SafeAreaView style={common.page}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <FormPage>
            <Text accessibilityRole="header" style={common.title}>
              {mode === "transfer"
                ? "내 계좌 이체 연결"
                : original
                  ? "구매·환불 연결 편집"
                  : "구매·환불 묶기"}
            </Text>
            <Text style={common.secondary}>
              {mode === "transfer"
                ? "이미 기록된 지출과 입금을 연결해요. 거래 금액·방향·날짜는 그대로 두고, 출금과 원금의 차이만 수수료로 구분해요."
                : "같은 구매의 기존 지출과 실제 환불 입금을 선택해요. 여러 지출과 여러 입금을 원하는 금액으로 배분할 수 있어요. 다른 구매와 연결된 거래는 제외해요."}
            </Text>
            {mode === "purchase" ? (
              <Field
                label="구매 이름"
                value={title}
                onChangeText={setTitle}
                maxLength={100}
                editable={!locked}
                placeholder="예: 운동용품 주문"
                placeholderTextColor={colors.secondary}
              />
            ) : null}
            {(["expense", "income"] as const).map((kind) => (
              <View key={kind} style={{ gap: 8 }}>
                <Text accessibilityRole="header" style={common.body}>
                  {kind === "expense" ? "원래 지출" : "실제 입금"} ·{" "}
                  {members.filter((row) => row.kind === kind).length}건
                </Text>
                {members
                  .filter((row) => row.kind === kind)
                  .map((row) => (
                    <View key={row.id} style={{ gap: 4, paddingVertical: 8 }}>
                      <Text style={common.body}>{choiceLabel(row)}</Text>
                      <Text style={common.secondary}>
                        {row.accountId
                          ? (accounts[row.accountId] ?? "계좌 이름 확인 필요")
                          : "계좌 미지정"}
                      </Text>
                    </View>
                  ))}
                <Action
                  label={
                    kind === "expense"
                      ? "기존 지출 선택 / 변경"
                      : "실제 입금 선택 / 변경"
                  }
                  secondary
                  disabled={locked}
                  action={() => setPicker(kind)}
                />
              </View>
            ))}
            {mode === "transfer" ? (
              <>
                <Field
                  label="이체 원금 (원)"
                  value={principal}
                  onChangeText={setPrincipal}
                  keyboardType="number-pad"
                  maxLength={16}
                  editable={!locked}
                  hint="실제 입금액과 같아야 해요. 출금이 더 크면 차액을 수수료로 표시해요."
                />
                {expenses[0] && incomes[0] ? (
                  <Text style={common.body}>
                    실제 출금 {expenses[0].amountKrw.toLocaleString("ko-KR")}원
                    · 실제 입금 {incomes[0].amountKrw.toLocaleString("ko-KR")}원
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <Text accessibilityRole="header" style={common.body}>
                  환불 배분 · {allocations.length}개
                </Text>
                {!allocations.length ? (
                  <Text style={common.secondary}>
                    환불이 아직 없으면 지출만 묶어 둘 수 있어요. 실제 입금이
                    있을 때 배분을 추가해 주세요.
                  </Text>
                ) : null}
                {allocations.map((item, index) => (
                  <View
                    key={index}
                    style={{
                      gap: 12,
                      paddingVertical: 16,
                      borderTopWidth: 1,
                      borderTopColor: colors.outline,
                    }}
                  >
                    <Text style={common.body}>배분 {index + 1}</Text>
                    <ChoiceField
                      label="어느 지출의 환불인가요?"
                      value={item.expenseTransactionId}
                      options={[
                        { id: null, name: "원지출 선택" },
                        ...expenses.map((row) => ({
                          id: row.id,
                          name: choiceLabel(row),
                        })),
                      ]}
                      disabled={locked}
                      onChange={(id) =>
                        editAllocation(index, { expenseTransactionId: id })
                      }
                    />
                    <ChoiceField
                      label="어느 실제 입금에서 배분하나요?"
                      value={item.incomeTransactionId}
                      options={[
                        { id: null, name: "입금 선택" },
                        ...incomes.map((row) => ({
                          id: row.id,
                          name: choiceLabel(row),
                        })),
                      ]}
                      disabled={locked}
                      onChange={(id) =>
                        editAllocation(index, { incomeTransactionId: id })
                      }
                    />
                    <Field
                      label={`배분 ${index + 1} 금액 (원)`}
                      value={item.amount}
                      onChangeText={(amount) =>
                        editAllocation(index, { amount })
                      }
                      keyboardType="number-pad"
                      maxLength={16}
                      editable={!locked}
                    />
                    <ChoiceField
                      label="금액 구분 (선택)"
                      value={item.component ?? null}
                      options={[
                        { id: null, name: "구분하지 않음" },
                        { id: "refund", name: "환불 원금" },
                        { id: "compensation", name: "보상" },
                      ]}
                      disabled={locked}
                      onChange={(component) =>
                        editAllocation(index, {
                          component: component as AllocationDraft["component"],
                        })
                      }
                    />
                    <Action
                      label={`배분 ${index + 1} 제거`}
                      secondary
                      disabled={locked}
                      action={() =>
                        setAllocations((old) =>
                          old.filter((_, i) => i !== index),
                        )
                      }
                    />
                  </View>
                ))}
                <Action
                  label="환불 배분 추가"
                  secondary
                  disabled={
                    locked ||
                    !expenses.length ||
                    !incomes.length ||
                    allocations.length >= 500
                  }
                  action={() =>
                    setAllocations((old) => [
                      ...old,
                      {
                        expenseTransactionId:
                          expenses.length === 1 ? expenses[0]!.id : null,
                        incomeTransactionId:
                          incomes.length === 1 ? incomes[0]!.id : null,
                        amount: "",
                        component: null,
                      },
                    ])
                  }
                />
                <Text style={common.secondary}>
                  같은 입금에서 나눈 모든 배분의 합계는 실제 입금액 이하여야
                  해요. 날짜는 각 거래의 원래 날짜를 유지해요.
                </Text>
                <Text style={common.body}>
                  선택한 원지출 {relationWon(totals.spent)} · 입력한 배분{" "}
                  {relationWon(totals.allocated)}
                  {totals.incomplete ? " (미완성 입력 있음)" : ""}
                </Text>
                {totals.incomes.map((item) => (
                  <Text
                    key={item.id}
                    style={
                      item.remaining < 0n ? common.error : common.secondary
                    }
                  >
                    {incomes.find((row) => row.id === item.id)?.occurredOn} 입금{" "}
                    {relationWon(item.amount)} · 배분{" "}
                    {relationWon(item.allocated)} ·{" "}
                    {item.remaining < 0n
                      ? `초과 ${relationWon(-item.remaining)}`
                      : `남은 금액 ${relationWon(item.remaining)}`}
                  </Text>
                ))}
                <Action
                  label="원지출을 넘는 환불은 초과 보상임을 확인했어요"
                  checked={approved}
                  secondary
                  disabled={locked}
                  action={() => setApproved((value) => !value)}
                />
              </>
            )}
            {error ? (
              <Text accessibilityRole="alert" style={common.error}>
                {error}
              </Text>
            ) : null}
            <Action
              label={
                busy
                  ? "저장 중…"
                  : mode === "transfer"
                    ? "기존 두 거래 연결"
                    : "구매·환불 연결 저장"
              }
              disabled={locked}
              action={() => {
                void save();
              }}
            />
            <Action
              label={blocked ? "초안 닫고 현재 목록 확인" : "취소"}
              secondary
              disabled={busy}
              action={close}
            />
          </FormPage>
        </KeyboardAvoidingView>
        {picker ? (
          <LedgerRelationsPicker
            manager={manager}
            kind={picker}
            selected={members.filter((row) => row.kind === picker)}
            multiple={mode === "purchase"}
            excluded={excluded}
            accounts={accounts}
            onClose={() => setPicker(null)}
            onSelect={(selected) => {
              setMembers((old) => [
                ...old.filter((row) => row.kind !== picker),
                ...selected,
              ]);
              if (mode === "transfer" && picker === "income" && selected[0])
                setPrincipal(String(selected[0].amountKrw));
              setPicker(null);
              setError("");
            }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
