import { useEffect, useRef, useState } from "react";
import { Alert, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  Account,
  OpeningBaseline,
  OpeningBaselineSave,
} from "@account-book/contracts";
import { ClientError, errorMessage } from "../api/client-error";
import type { SessionManager } from "../auth/session-manager";
import {
  clearOpeningBaselineInput,
  openingBaselineDraft,
  openingBaselineInput,
  OpeningBaselineInputError,
  type OpeningBaselineDraft,
} from "../ledger/opening-baseline-form";
import { formatLedgerKrw } from "../ledger/ledger-summary-model";
import { Action, ChoiceField, Field, FormPage } from "./form-controls";
import { common } from "./theme";

/** 서버의 시작 잔액과 기록 기반 잔액을 구분한다. 오래된 조회·실패한 저장을 자동 재전송하지 않는다. */
export function OpeningBaselinesScreen({
  manager,
  onClose,
}: {
  manager: SessionManager;
  onClose(): void;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [defaultZone, setDefaultZone] = useState("Asia/Seoul");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<OpeningBaseline | null>(null);
  const [draft, setDraft] = useState<OpeningBaselineDraft | null>(null);
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [mustReload, setMustReload] = useState(false);
  const [refresh, setRefresh] = useState(0),
    [accountsRefresh, setAccountsRefresh] = useState(0);
  const generation = useRef(0),
    savePending = useRef(false);
  useEffect(() => {
    let alive = true;
    void Promise.all([manager.accounts(true), manager.profile()])
      .then(([result, profile]) => {
        if (!alive) return;
        setAccounts(result.items);
        setDefaultZone(profile.ledgerTimeZone ?? "Asia/Seoul");
        setError("");
      })
      .catch((cause) => {
        if (alive) setError(errorMessage(cause));
      });
    return () => {
      alive = false;
    };
  }, [manager, accountsRefresh]);
  useEffect(() => {
    const run = ++generation.current;
    setBaseline(null);
    setDraft(null);
    setError("");
    setNotice("");
    setMustReload(false);
    if (!accountId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void manager
      .openingBaseline(accountId)
      .then((value) => {
        if (generation.current !== run) return;
        setBaseline(value);
        setDraft(
          openingBaselineDraft(value, defaultZone, new Date().toISOString()),
        );
      })
      .catch((cause) => {
        if (generation.current === run) setError(errorMessage(cause));
      })
      .finally(() => {
        if (generation.current === run) setLoading(false);
      });
    return () => {
      generation.current += 1;
    };
  }, [manager, accountId, defaultZone, refresh]);
  const account = accounts?.find((row) => row.id === accountId);
  const readOnly = Boolean(
    account?.archivedAt || baseline?.legacyOpeningBalance,
  );
  const disabled = saving || loading || readOnly;
  const patch = (value: Partial<OpeningBaselineDraft>) => {
    setDraft((current) => (current ? { ...current, ...value } : current));
    setNotice("");
    if (!mustReload) setError("");
  };
  const save = async (value: OpeningBaselineSave) => {
    if (
      !accountId ||
      !baseline ||
      savePending.current ||
      mustReload ||
      readOnly
    )
      return;
    savePending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    const run = generation.current;
    try {
      const saved = await manager.saveOpeningBaseline(accountId, value);
      if (generation.current !== run) return;
      setBaseline(saved);
      setDraft(
        openingBaselineDraft(saved, defaultZone, new Date().toISOString()),
      );
      setNotice(
        saved.amountKrw === null
          ? "시작 잔액을 미설정 상태로 바꿨어요. 거래 기록은 그대로예요."
          : "시작 잔액을 저장했어요.",
      );
    } catch (cause) {
      if (generation.current !== run) return;
      setMustReload(true);
      setError(
        cause instanceof ClientError && cause.code === "LEDGER_VERSION_CONFLICT"
          ? "다른 화면에서 변경됐거나 이전 방식의 시작 잔액이 있어요. 최신 내용을 다시 불러와 확인한 뒤 수정해 주세요."
          : `${errorMessage(cause)} 저장 결과를 먼저 다시 조회해 주세요. 자동으로 재시도하지 않았어요.`,
      );
    } finally {
      savePending.current = false;
      if (generation.current === run) setSaving(false);
    }
  };
  const submit = () => {
    if (!baseline || !draft) return;
    try {
      void save(
        openingBaselineInput(baseline, draft, new Date().toISOString()),
      );
    } catch (cause) {
      setError(
        cause instanceof OpeningBaselineInputError
          ? cause.message
          : "입력한 잔액과 기준 시각을 확인해 주세요.",
      );
    }
  };
  return (
    <Modal
      visible
      animationType="none"
      onRequestClose={() => {
        if (!savePending.current) onClose();
      }}
    >
      <SafeAreaView style={common.page}>
        <FormPage>
          <Text accessibilityRole="header" style={common.title}>
            시작 잔액
          </Text>
          <Text style={common.secondary}>
            특정 시점의 잔액을 직접 설정하고 이후 기록으로 계산해요. 은행에서
            조회한 실제 잔고가 아니에요. 미설정은 0원과 달라요.
          </Text>
          <ChoiceField
            label="계좌"
            value={accountId}
            disabled={!accounts || saving}
            options={[
              { id: null, name: "계좌를 선택해 주세요" },
              ...(accounts ?? []).map((row) => ({
                id: row.id,
                name: `${row.name}${row.archivedAt ? " (보관)" : ""}`,
              })),
            ]}
            onChange={(id) => {
              if (id !== accountId) {
                setBaseline(null);
                setDraft(null);
                setAccountId(id);
              }
            }}
          />
          {!accounts && !error ? (
            <Text accessibilityLiveRegion="polite" style={common.secondary}>
              계좌 목록을 불러오는 중이에요.
            </Text>
          ) : null}
          {accounts?.length === 0 ? (
            <Text style={common.body}>
              설정할 계좌가 없어요. 계좌 관리에서 먼저 계좌를 만들어 주세요.
            </Text>
          ) : null}
          {loading ? (
            <Text
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}
              style={common.secondary}
            >
              선택한 계좌의 시작 잔액을 불러오는 중이에요.
            </Text>
          ) : null}
          {baseline && draft ? (
            <>
              <View style={{ gap: 8 }}>
                <Text style={common.body}>
                  저장된 시작 잔액:{" "}
                  {baseline.amountKrw === null
                    ? "미설정"
                    : formatLedgerKrw(baseline.amountKrw)}
                </Text>
                <Text style={common.body}>
                  기록 기반 잔액:{" "}
                  {baseline.recordedBalanceKrw === null
                    ? baseline.amountKrw === null
                      ? "시작 잔액 미설정"
                      : "시각이 불명확하여 산출할 수 없음"
                    : `${formatLedgerKrw(baseline.recordedBalanceKrw)}${baseline.estimatedTransactionCount ? " (추정 포함)" : ""}`}
                </Text>
                {baseline.amountKrw !== null ? (
                  <Text style={common.body}>
                    기준 이후 기록 순변동:{" "}
                    {formatLedgerKrw(baseline.recordedNetChangeKrw, true)}
                  </Text>
                ) : null}
                <Text style={common.secondary}>
                  기준 시점과 앞뒤가 불명확한 기록{" "}
                  {baseline.uncertainTransactionCount}건 · 계산에 추정 시각이
                  포함된 기록 {baseline.estimatedTransactionCount}건
                </Text>
                <Text selectable style={common.secondary}>
                  계산 시각 (UTC): {baseline.calculatedAt}
                </Text>
              </View>
              {baseline.legacyOpeningBalance ? (
                <Text accessibilityRole="alert" style={common.error}>
                  이전 방식의 시작 잔액 기록이 있어요. 이중 반영을 막기 위해
                  이관 전에는 여기서 편집하거나 해제할 수 없어요.
                </Text>
              ) : null}
              {account?.archivedAt ? (
                <Text style={common.secondary}>
                  보관한 계좌는 조회만 가능해요.
                </Text>
              ) : null}
              <Field
                label="시작 잔액 (원)"
                hint="예: 150000, 0, -30000. 부채 등 음수 잔액은 -를 붙여 주세요."
                value={draft.amount}
                editable={!disabled}
                maxLength={18}
                onChangeText={(amount) => patch({ amount })}
              />
              {baseline.referenceAt ? (
                <>
                  <Text selectable style={common.secondary}>
                    저장된 기준 순간 (UTC): {baseline.referenceAt}
                    {"\n"}기준 날짜: {baseline.referenceOn} · 시간대:{" "}
                    {baseline.timeZone}
                  </Text>
                  <Action
                    label="기준 시각도 변경"
                    checked={draft.changeTime}
                    secondary
                    disabled={disabled}
                    action={() => patch({ changeTime: !draft.changeTime })}
                  />
                  {!draft.changeTime ? (
                    <Text style={common.secondary}>
                      금액만 저장하면 기존 기준 시각의 초·밀리초와 시간대가
                      그대로 유지돼요.
                    </Text>
                  ) : null}
                </>
              ) : null}
              {draft.changeTime ? (
                <>
                  <Field
                    label="기준 날짜 (YYYY-MM-DD)"
                    value={draft.date}
                    maxLength={10}
                    editable={!disabled}
                    onChangeText={(date) => patch({ date })}
                  />
                  <Field
                    label="기준 시각 (HH:mm)"
                    value={draft.clock}
                    maxLength={5}
                    editable={!disabled}
                    onChangeText={(clock) => patch({ clock })}
                  />
                  <Field
                    label="IANA 시간대"
                    hint="예: Asia/Seoul. 기기 시간대로 자동 변경하지 않아요."
                    value={draft.timeZone}
                    maxLength={128}
                    autoCapitalize="none"
                    editable={!disabled}
                    onChangeText={(timeZone) => patch({ timeZone })}
                  />
                  <Text style={common.secondary}>
                    새 기준 시각은 초·밀리초가 00.000으로 저장돼요. 미래 또는
                    일광 절약 시간 전환으로 겹치거나 존재하지 않는 시각은 사용할
                    수 없어요.
                  </Text>
                </>
              ) : null}
              <Action
                label={saving ? "저장 중…" : "시작 잔액 저장"}
                disabled={disabled || mustReload}
                action={submit}
              />
              {baseline.amountKrw !== null ? (
                <Action
                  label="시작 잔액을 미설정으로 변경"
                  secondary
                  disabled={disabled || mustReload}
                  action={() =>
                    Alert.alert(
                      "시작 잔액 해제",
                      "시작 잔액과 기준 시각을 미설정으로 바꿔요. 0원으로 바꾸는 것이 아니며 거래 기록은 삭제하지 않아요.",
                      [
                        { text: "취소", style: "cancel" },
                        {
                          text: "미설정으로 변경",
                          style: "destructive",
                          onPress: () => {
                            void save(clearOpeningBaselineInput(baseline));
                          },
                        },
                      ],
                    )
                  }
                />
              ) : null}
            </>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {error}
            </Text>
          ) : null}
          {notice ? (
            <Text accessibilityLiveRegion="polite" style={common.body}>
              {notice}
            </Text>
          ) : null}
          {saving ? (
            <Text
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}
              style={common.secondary}
            >
              서버의 저장 결과를 기다리는 중이에요.
            </Text>
          ) : null}
          {!accounts && error ? (
            <Action
              label="계좌 목록 다시 불러오기"
              action={() => {
                setError("");
                setAccountsRefresh((value) => value + 1);
              }}
            />
          ) : null}
          {accountId ? (
            <Action
              label="최신 내용 다시 불러오기"
              secondary
              disabled={saving || loading}
              action={() =>
                Alert.alert(
                  "최신 내용 확인",
                  "작성 중인 입력은 지우고 서버에 저장된 시작 잔액을 다시 불러와요.",
                  [
                    { text: "취소", style: "cancel" },
                    {
                      text: "다시 불러오기",
                      onPress: () => setRefresh((value) => value + 1),
                    },
                  ],
                )
              }
            />
          ) : null}
          <Action label="닫기" secondary disabled={saving} action={onClose} />
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
