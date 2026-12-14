import { useEffect, useState } from "react";
import { FlatList, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Account, Category, LedgerSummary } from "@account-book/contracts";
import { ClientError, errorMessage } from "../api/client-error";
import type { SessionManager } from "../auth/session-manager";
import {
  formatLedgerKrw,
  ledgerSummaryQuery,
  summaryBucketLabel,
  summaryFilterLabel,
  summaryGroupChoices,
  type SummaryGroup,
} from "../ledger/ledger-summary-model";
import type { SearchFilters } from "../ledger/transaction-filters";
import { Action, ChoiceField } from "./form-controls";
import { TransactionFilterScreen } from "./transaction-filter-screen";
import { common } from "./theme";

type Totals = LedgerSummary["totals"];
/** 응답 필드를 그대로 표시한다. 이체·환불 차감이나 전체 합계를 화면에서 재계산하지 않는다. */
function SummaryAmounts({
  value,
  detailed,
}: {
  value: Totals;
  detailed: boolean;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={common.secondary}>기록 {value.count}건</Text>
      <Text style={common.body}>
        현금흐름 수입: {formatLedgerKrw(value.incomeKrw)}
      </Text>
      <Text style={common.body}>
        현금흐름 지출: {formatLedgerKrw(value.expenseKrw)}
      </Text>
      <Text style={common.body}>
        순변동: {formatLedgerKrw(value.netChangeKrw, true)}
      </Text>
      <Text style={common.body}>
        소비순액: {formatLedgerKrw(value.netConsumptionKrw)}
      </Text>
      {detailed ? (
        <>
          <Text style={common.body}>
            이체 원금 입금: {formatLedgerKrw(value.transferInKrw)}
          </Text>
          <Text style={common.body}>
            이체 원금 출금: {formatLedgerKrw(value.transferOutKrw)}
          </Text>
          <Text style={common.body}>
            이체 원금·환불 입금 제외 수입:{" "}
            {formatLedgerKrw(value.incomeExcludingTransfersAndReturnsKrw)}
          </Text>
          <Text style={common.body}>
            이체 원금 제외 지출:{" "}
            {formatLedgerKrw(value.expenseExcludingTransfersKrw)}
          </Text>
          <Text style={common.body}>
            연결된 환불 입금: {formatLedgerKrw(value.linkedReturnKrw)}
          </Text>
          <Text style={common.body}>
            추가 보상 입금: {formatLedgerKrw(value.compensationKrw)}
          </Text>
        </>
      ) : null}
      <Text style={common.secondary}>
        시각이 불명확하거나 기기 수신 시각으로 추정한 기록{" "}
        {value.uncertainTimeCount}건
      </Text>
    </View>
  );
}

/** 거래 검색 필터를 재사용하며 구간을 잘라 합계처럼 보이지 않게 서버의 366개 제한을 안내한다. */
export function LedgerSummaryScreen({
  manager,
  onClose,
}: {
  manager: SessionManager;
  onClose(): void;
}) {
  const [query, setQuery] = useState<{
    filters: SearchFilters;
    groupBy: SummaryGroup;
  }>({ filters: {}, groupBy: "month" });
  const [result, setResult] = useState<{
    summary: LedgerSummary;
    accounts: Account[];
    categories: Category[];
  } | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [filterOpen, setFilterOpen] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    setResult(null);
    setExpanded(new Set());
    void (async () => {
      try {
        const [summary, accounts, categories] = await Promise.all([
          manager.ledgerSummary(
            ledgerSummaryQuery(query.filters, query.groupBy),
          ),
          manager.accounts(true),
          manager.categories(true),
        ]);
        if (summary.groupBy !== query.groupBy)
          throw new ClientError("INVALID_RESPONSE");
        if (alive)
          setResult({
            summary,
            accounts: accounts.items,
            categories: categories.items,
          });
      } catch (cause) {
        if (alive)
          setError(
            cause instanceof ClientError &&
              cause.code === "LEDGER_VALIDATION_FAILED"
              ? "요청 범위나 집계값을 확인할 수 없어요. 구간이 366개를 넘으면 표시할 수 없으니 기간을 좁히거나 월별·연도별·전체 합계로 바꿔 주세요."
              : errorMessage(cause),
          );
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [manager, query, refresh]);
  const apply = (next: typeof query) => {
    setResult(null);
    setError("");
    setLoading(true);
    setQuery(next);
  };
  return (
    <Modal visible animationType="none" onRequestClose={onClose}>
      <SafeAreaView style={common.page}>
        <FlatList
          data={result?.summary.buckets ?? []}
          keyExtractor={(item) => item.key}
          extraData={expanded}
          contentContainerStyle={[
            common.container,
            { paddingTop: 16, paddingBottom: 40, gap: 24 },
          ]}
          ListHeaderComponent={
            <View style={{ gap: 24 }}>
              <Text accessibilityRole="header" style={common.title}>
                통계
              </Text>
              <Text style={common.secondary}>
                날짜는 거래에 저장된 장부 기준 날짜예요. 시작 잔액과 삭제된
                거래는 통계에 포함되지 않아요.
              </Text>
              <Text style={common.body}>
                {summaryFilterLabel(query.filters)}
              </Text>
              <Action
                label="계좌·카테고리·기간 선택"
                secondary
                action={() => setFilterOpen(true)}
              />
              <ChoiceField
                label="묶어 보기"
                value={query.groupBy}
                options={summaryGroupChoices}
                disabled={false}
                onChange={(group) => {
                  if (group && group !== query.groupBy)
                    apply({ ...query, groupBy: group as SummaryGroup });
                }}
              />
              {loading ? (
                <Text
                  accessibilityLiveRegion="polite"
                  accessibilityState={{ busy: true }}
                  style={common.secondary}
                >
                  선택한 범위의 통계를 불러오는 중이에요.
                </Text>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" style={common.error}>
                  {error}
                </Text>
              ) : null}
              <Action
                label="다시 조회"
                secondary
                disabled={loading}
                action={() => setRefresh((value) => value + 1)}
              />
              {result ? (
                <>
                  <Text accessibilityRole="header" style={common.title}>
                    선택 범위 합계
                  </Text>
                  <SummaryAmounts value={result.summary.totals} detailed />
                  <Text style={common.secondary}>
                    현금흐름에는 이체와 환불도 포함돼요. 별도 지표에서는 연결된
                    이체 원금만 제외하므로 이체 수수료는 지출에 남아요. 추가
                    보상은 환불 원금과 따로 표시하며 수입에 포함돼요.
                    {"\n"}소비순액은 지출에서 이체 출금 원금과 연결된 환불을 뺀
                    금액이에요. 환불·보상을 구분하지 않은 배분은 환불로 계산하고,
                    명시한 보상은 소비순액에서 빼지 않아요. 환불은 실제 입금
                    날짜에 반영하므로 환불만 있는 기간은 음수가 될 수 있어요.
                  </Text>
                  {result.summary.totals.count === 0 ? (
                    <Text style={common.body}>
                      선택한 조건에 맞는 수입·지출 기록이 없어요. 기간이나
                      계좌·카테고리 선택을 바꿔 보세요.
                    </Text>
                  ) : null}
                  {result.summary.buckets.length ? (
                    <Text accessibilityRole="header" style={common.title}>
                      구간별 내역 · {result.summary.buckets.length}개
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
          }
          renderItem={({ item }) => {
            const label = summaryBucketLabel(
              query.groupBy,
              item.key,
              result?.accounts ?? [],
              result?.categories ?? [],
            );
            const detailed = expanded.has(item.key);
            return (
              <View style={{ gap: 12 }}>
                <Text accessibilityRole="header" style={common.body}>
                  {label}
                </Text>
                <SummaryAmounts value={item.totals} detailed={detailed} />
                <Action
                  label={`${label} ${detailed ? "세부 지표 접기" : "이체·환불 세부 지표 보기"}`}
                  secondary
                  action={() =>
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(item.key)) next.delete(item.key);
                      else next.add(item.key);
                      return next;
                    })
                  }
                />
              </View>
            );
          }}
          ListFooterComponent={
            <Action label="닫기" secondary action={onClose} />
          }
        />
        {filterOpen ? (
          <TransactionFilterScreen
            manager={manager}
            value={query.filters}
            onClose={() => setFilterOpen(false)}
            onApply={(filters) => {
              setFilterOpen(false);
              apply({ ...query, filters });
            }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
