import { useEffect, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Transaction, UpdateTransactionInput } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { errorMessage } from "../api/client-error";
import { Action, FormPage } from "./form-controls";
import { transactionLabel } from "./ledger-presentation";
import { TransactionEditFields } from "./transaction-edit-fields";
import {
  buildTransactionEdit,
  hasCounterpartyEdit,
  hasTransactionEdits,
  transactionEditDraft,
  transactionEditFailure,
  transactionEditPreview,
  type TransactionEditChoices,
  type TransactionEditDraft,
} from "./transaction-edit-model";
import { common } from "./theme";

/** @param row 원본 snapshot @param manager 현재 계정 경계. 기존 거래만 PATCH하며 새 거래/규칙은 만들지 않는다. */
export function TransactionEditScreen({
  row,
  manager,
  onClose,
  onSaved,
  onCreateRule,
}: {
  row: Transaction;
  manager: SessionManager;
  onClose(): void;
  onSaved(): void;
  onCreateRule?(row: Transaction): void;
}) {
  const [draft, setDraft] = useState(() => transactionEditDraft(row));
  const [review, setReview] = useState<UpdateTransactionInput | null>(null);
  const activeReview = useRef<UpdateTransactionInput | null>(null);
  const [choices, setChoices] = useState<TransactionEditChoices | null>(null);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [blocked, setBlocked] = useState(false);
  const alive = useRef(true),
    pending = useRef(false),
    loadGeneration = useRef(0);
  const label = transactionLabel(row);
  const changed = hasTransactionEdits(row, draft);

  async function loadChoices() {
    if (!alive.current || pending.current || activeReview.current) return;
    const generation = ++loadGeneration.current;
    setLoading(true);
    setError("");
    try {
      const [accounts, categories] = await Promise.all([
        manager.accounts(),
        manager.categories(),
      ]);
      if (alive.current && generation === loadGeneration.current)
        setChoices({ accounts: accounts.items, categories: categories.items });
    } catch (cause) {
      if (alive.current && generation === loadGeneration.current) {
        setChoices(null);
        setError(errorMessage(cause));
      }
    } finally {
      if (alive.current && generation === loadGeneration.current)
        setLoading(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void loadChoices();
    return () => {
      alive.current = false;
      activeReview.current = null;
      loadGeneration.current++;
    };
  }, []);
  function close() {
    if (blocked) { onClose(); return; }
    if (pending.current) return;
    if (!changed) {
      onClose();
      return;
    }
    Alert.alert(
      "편집을 닫을까요?",
      "화면에 입력한 내용은 보관되지 않아요. 저장 결과가 불명확한 경우 목록에서 확인해 주세요.",
      [
        { text: "계속 편집", style: "cancel" },
        { text: "닫고 목록 확인", onPress: onClose },
      ],
    );
  }
  function edit(patch: Partial<TransactionEditDraft>) {
    if (!alive.current || activeReview.current || pending.current || loading || blocked) return;
    setDraft((previous) => ({ ...previous, ...patch }));
    setError("");
  }
  function prepareSave() {
    if (!alive.current || pending.current || activeReview.current || loading || blocked || !choices) return;
    let input;
    try {
      input = buildTransactionEdit(row, draft, choices);
    } catch (cause) {
      setError(transactionEditFailure(cause).message);
      return;
    }
    if (!input) return;
    if (input.counterpartyName !== undefined) {
      activeReview.current = input;
      setReview(input);
    } else {
      void persist(input);
    }
  }
  function finishReview(input: UpdateTransactionInput, confirm: boolean) {
    if (!alive.current || activeReview.current !== input) return;
    activeReview.current = null;
    setReview(null);
    if (confirm) void persist(input);
  }
  async function persist(input: UpdateTransactionInput) {
    if (!alive.current || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await manager.updateTransaction(row.id, input);
      if (alive.current) onSaved();
    } catch (cause) {
      if (!alive.current) return;
      const failure = transactionEditFailure(cause);
      setError(failure.message);
      setBlocked(failure.mustReload);
      // 성공 또는 결과 확인이 필요한 경우에는 목록에서 다시 열기 전까지 재전송하지 않는다.
      pending.current = failure.mustReload;
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  if (review && choices) return (
    <Modal visible animationType="none" onRequestClose={() => finishReview(review, false)}>
      <SafeAreaView style={common.page}>
        <FormPage>
          <Text accessibilityRole="header" style={common.title}>변경 내용 확인</Text>
          <Text style={common.body}>{label.detail} · {label.amount}</Text>
          {transactionEditPreview(row, review, choices).map((line) => <Text key={line} style={common.body}>{line}</Text>)}
          <Text style={common.secondary}>이 거래만 수정해요. 새 거래나 알림 형식 제안은 만들지 않아요.</Text>
          <Action label="이 거래에 저장" action={() => finishReview(review, true)} />
          <Action label="다시 편집" secondary action={() => finishReview(review, false)} />
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
  return (
    <Modal visible animationType="none" onRequestClose={close}>
      <SafeAreaView style={common.page}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <FormPage>
            <Text accessibilityRole="header" style={common.title}>
              거래 정리
            </Text>
            <Text style={common.body}>
              {label.detail} · {label.amount}
            </Text>
            <Text style={common.secondary}>
              이 거래의 계좌·카테고리·상대명·메모만 수정해요. 미지정 상태도
              합계에 포함되고, 다른 거래나 자동분류 규칙에는 적용되지 않아요.
            </Text>
            {loading ? (
              <Text accessibilityLiveRegion="polite" style={common.secondary}>
                선택 목록을 불러오는 중…
              </Text>
            ) : null}
            <TransactionEditFields
              row={row}
              draft={draft}
              choices={choices ?? { accounts: [], categories: [] }}
              locked={loading || busy || blocked || !choices}
              edit={edit}
            />
            {error ? (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={common.error}
              >
                {error}
              </Text>
            ) : null}
            {!blocked ? (
              <Action
                label="선택 목록 새로 불러오기"
                secondary
                disabled={busy || loading}
                action={() => {
                  void loadChoices();
                }}
              />
            ) : null}
            <Action
              label={busy ? "저장 중…" : hasCounterpartyEdit(row, draft) ? "변경 내용 확인" : "이 거래 저장"}
              disabled={!changed || loading || busy || blocked || !choices}
              action={prepareSave}
            />
            {row.classification ? (
              <Text style={common.secondary}>
                자동분류 규칙으로 지정됨 · 규칙 버전{" "}
                {row.classification.ruleVersion}
              </Text>
            ) : null}
            {onCreateRule &&
            (row.kind === "income" || row.kind === "expense") ? (
              <>
                <Text style={common.secondary}>
                  규칙 작성은 별도 선택이에요. 편집한 거래는 먼저 저장한 뒤 다시
                  열어 주세요.
                </Text>
                <Action
                  label="저장된 이 거래로 새 규칙 작성"
                  secondary
                  disabled={
                    changed ||
                    loading ||
                    busy ||
                    blocked ||
                    !row.counterpartyName
                  }
                  action={() => onCreateRule(row)}
                />
              </>
            ) : null}
            <Action
              label={blocked ? "닫고 목록 확인" : "취소"}
              secondary
              disabled={busy}
              action={close}
            />
          </FormPage>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
