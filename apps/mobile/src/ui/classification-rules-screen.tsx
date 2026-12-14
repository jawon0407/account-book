import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import { MAX_CLASSIFICATION_RULES } from "@account-book/contracts";
import type {
  Account,
  Category,
  ClassificationRule,
  ClassificationRuleSave,
  Transaction,
} from "@account-book/contracts";
import type { VersionedSettings } from "../ledger/versioned-settings";
import type { SessionManager } from "../auth/session-manager";
import { Action, FormPage } from "./form-controls";
import { ClassificationRuleFields } from "./classification-rule-fields";
import { ReviewTransactionPicker } from "./review-transaction-picker";
import { common } from "./theme";
export function emptyRule(row?: Transaction): ClassificationRuleSave {
  return {
    id: randomUUID(),
    expectedVersion: 0,
    name: "",
    enabled: false,
    kind: row?.kind === "income" ? "income" : "expense",
    categoryId: row?.categoryId ?? "",
    counterparties: [row?.counterpartyName ?? ""],
    accountId: row?.accountId ?? null,
    sourceApp: null,
    minAmount: null,
    maxAmount: null,
    weekdays: [],
    startTime: null,
    endTime: null,
  };
}
/** 규칙은 선택 기능이다. 초안/응답 불명 상태는 계정 전용 모델에 보존하고 미리보기는 원장을 변경하지 않는다. */
export function ClassificationRulesScreen({
  model,
  manager,
  onClose,
  initial,
}: {
  model: VersionedSettings<ClassificationRule, ClassificationRuleSave>;
  manager: SessionManager;
  onClose(): void;
  initial?: Transaction;
}) {
  const state = useSyncExternalStore(model.subscribe, model.snapshot),
    [accounts, setAccounts] = useState<Account[]>([]),
    [categories, setCategories] = useState<Category[]>([]),
    [error, setError] = useState("");
  const [preview, setPreview] = useState<{
      signature: string;
      text: string;
    } | null>(null),
    [picking, setPicking] = useState(false),
    [previewing, setPreviewing] = useState(false);
  const alive = useRef(true),
    previewPending = useRef(false);
  useEffect(() => {
    alive.current = true;
    void model.load().then(() => {
      if (alive.current && initial && !model.snapshot().draft) {
        if (model.snapshot().items.length >= MAX_CLASSIFICATION_RULES)
          setError("규칙은 최대 100개예요. 기존 규칙을 수정해 주세요.");
        else model.begin(emptyRule(initial));
      }
    });
    void Promise.all([manager.accounts(true), manager.categories(true)])
      .then(([a, c]) => {
        if (alive.current) {
          setAccounts(a.items);
          setCategories(c.items);
        }
      })
      .catch(() => {
        if (alive.current)
          setError(
            "계좌·카테고리를 확인하지 못했어요. 화면을 다시 열어 주세요.",
          );
      });
    return () => {
      alive.current = false;
    };
  }, [model, manager]);
  const d = state.draft,
    locked = state.saving || state.blocked || previewing,
    signature = JSON.stringify(d);
  function close() {
    if (state.saving || previewing) return;
    if (d)
      Alert.alert(
        "목록으로 돌아갈까요?",
        "저장하지 않은 규칙 입력은 사라져요.",
        [
          { text: "계속 편집", style: "cancel" },
          { text: "돌아가기", onPress: () => model.cancel() },
        ],
      );
    else onClose();
  }
  async function showPreview(row: Transaction) {
    if (!d || previewPending.current) return;
    previewPending.current = true;
    setPreviewing(true);
    setPicking(false);
    setError("");
    try {
      const result = await manager.previewClassificationRule(
        { ...d, enabled: true },
        row.id,
      );
      if (alive.current)
        setPreview({
          signature,
          text: `사용으로 켠 경우: ${result.outcome === "matched" ? `‘${categories.find((c) => c.id === result.categoryId)?.name ?? "선택 분류"}’로 분류` : result.outcome === "conflict" ? "다른 규칙과 충돌하여 미분류" : result.outcome === "inactive_category" ? "보관/미확인 분류여서 적용 안 함" : "조건에 맞지 않아 미분류"}. 선택한 거래는 변경하지 않았어요.`,
        });
    } catch {
      if (alive.current)
        setError(
          "입력 조건과 거래를 확인해 주세요. 미리보기를 계산하지 못했어요.",
        );
    } finally {
      previewPending.current = false;
      if (alive.current) setPreviewing(false);
    }
  }
  return (
    <Modal visible onRequestClose={close}>
      <SafeAreaView style={common.page}>
        <FormPage>
          <Action
            label={d ? "규칙 목록으로" : "장부로 돌아가기"}
            secondary
            disabled={state.saving || previewing}
            action={close}
          />
          <Text style={common.title}>선택형 자동분류</Text>
          <Text style={common.secondary}>
            규칙은 최대 100개이며 필수가 아니에요. 직접 켠 규칙만 새로 접수되는
            알림 거래에 적용해요. 과거 기록·수기 편집·중복 후보를 수동 확정한
            거래는 바꾸지 않아요. 여러 분류가 일치하면 미분류로 남겨요.
          </Text>
          {error || state.error ? (
            <Text style={common.error} accessibilityRole="alert">
              {error || state.error}
            </Text>
          ) : null}
          {d ? (
            <>
              <ClassificationRuleFields
                draft={d}
                accounts={accounts}
                categories={categories}
                locked={locked}
                edit={(p) => model.edit(p)}
              />
              <Action
                label="거래를 골라 켜짐 가정 미리보기"
                secondary
                disabled={locked}
                action={() => setPicking(true)}
              />
              {preview?.signature === signature ? (
                <Text style={common.secondary}>{preview.text}</Text>
              ) : null}
              <Action
                label={state.saving ? "저장 중…" : "규칙 저장"}
                disabled={locked}
                action={() => {
                  void model.save();
                }}
              />
            </>
          ) : (
            <>
              <Action
                label="새 규칙 만들기 (기본 꺼짐)"
                disabled={
                  !state.loaded ||
                  state.items.length >= MAX_CLASSIFICATION_RULES
                }
                action={() => model.begin(emptyRule())}
              />
              <Action
                label="목록 새로고침"
                secondary
                disabled={state.loading}
                action={() => {
                  void model.load();
                }}
              />
              {state.items.map((r) => (
                <View key={r.id} style={{ gap: 8, paddingVertical: 12 }}>
                  <Text style={common.body}>
                    {r.name} · {r.enabled ? "사용" : "사용 안 함"}
                  </Text>
                  <Text style={common.secondary}>
                    {r.counterparties.join(" / ")} →{" "}
                    {categories.find((c) => c.id === r.categoryId)?.name ??
                      "분류 확인 필요"}
                  </Text>
                  <Action
                    label="수정·사용 여부 변경"
                    secondary
                    action={() => {
                      const { version, updatedAt: _date, ...fields } = r;
                      void _date;
                      model.begin({ ...fields, expectedVersion: version });
                    }}
                  />
                </View>
              ))}
              {!state.items.length && state.loaded ? (
                <Text style={common.secondary}>
                  저장한 규칙이 없어요. 거래를 수동 분류해도 규칙이 저절로
                  만들어지지 않아요.
                </Text>
              ) : null}
            </>
          )}
          {picking ? (
            <ReviewTransactionPicker
              manager={manager}
              onClose={() => setPicking(false)}
              onSelect={(r) => {
                void showPreview(r);
              }}
            />
          ) : null}
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
