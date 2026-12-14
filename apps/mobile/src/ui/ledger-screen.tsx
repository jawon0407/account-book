import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Account, Category, Transaction } from "@account-book/contracts";
import registerCalendarIcon from "../../assets/navigation/register-calendar.png";
import registerSearchIcon from "../../assets/navigation/register-search.png";
import registerListIcon from "../../assets/navigation/register-list.png";
import previousMonthIcon from "../../assets/navigation/register-prev.png";
import nextMonthIcon from "../../assets/navigation/register-next.png";
import type { SessionManager } from "../auth/session-manager";
import { errorMessage } from "../api/client-error";
import {
  transactionLabel,
  mergePage,
  visibleReviewCount,
} from "./ledger-presentation";
import { cashFlowInk, colors, common } from "./theme";
import { TransactionTimeReviewScreen } from "./transaction-time-review-screen";
import { TransactionEditScreen } from "./transaction-edit-screen";
import { ReferenceManagementScreen } from "./reference-management-screen";
import type { ReferenceScope } from "../ledger/reference-management";
import type { ReferenceWorkspace } from "../ledger/reference-workspace";
import {
  TransactionReviewFilter,
  type ReviewFilter,
} from "./transaction-review-filter";
import { TransactionFilterScreen } from "./transaction-filter-screen";
import type { SearchFilters } from "../ledger/transaction-filters";
import { SourceMappingsScreen } from "./source-mappings-screen";
import { NotificationReviewsScreen } from "./notification-reviews-screen";
import { ClassificationRulesScreen } from "./classification-rules-screen";
import { LedgerRelationsScreen } from "./ledger-relations-screen";
import { OpeningBaselinesScreen } from "./opening-baselines-screen";
import { LedgerSummaryScreen } from "./ledger-summary-screen";
import { Action } from "./form-controls";
import {
  calendarAnchorFor,
  calendarScope,
  listQuery,
  monthRange,
  registerSummaryQuery,
  type RegisterKind,
} from "../ledger/register-view";
import {
  dateTitle,
  RegisterCalendar,
  RegisterDayHeading,
  RegisterChip,
  RegisterPicker,
  RegisterTotals,
  useRegisterTotals,
} from "./register-controls";
import { RegisterDaySheet } from "./register-day-sheet";
import { useRegisterReveal } from "./register-readiness";
import {
  prepareRegisterDays,
  type RegisterDayTotals,
} from "./register-day-totals";
import { TabLoadingFallback } from "./tab-loading-fallback";
import {
  LedgerManagementMenu,
  type LedgerManagementAction,
} from "./ledger-management-menu";

/** @param manager 현재 계정 전용 session manager. 조회 결과는 이 화면의 메모리에만 둔다. */
export function LedgerScreen({
  isActive = true,
  manager,
  onCreate,
  onCollector,
  onLoadStarted,
  onLoaded,
  notice,
  createLabel,
  references,
  onReferencesChanged,
  zone,
}: {
  isActive?: boolean;
  manager: SessionManager;
  onCreate: () => void;
  onCollector: () => void;
  onLoadStarted: () => object | null;
  onLoaded: (receipt: object | null) => void;
  notice: ReactNode;
  createLabel: string;
  references: ReferenceWorkspace;
  onReferencesChanged: () => void;
  zone?: string | undefined;
}) {
  const [rows, setRows] = useState<Transaction[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Transaction | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [managing, setManaging] = useState<ReferenceScope | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const today = calendarAnchorFor({}, zone);
  const [searchFilter, setSearchFilter] = useState<SearchFilters>(
    today ? monthRange(today) : {},
  );
  const [searching, setSearching] = useState(false);
  const [mapping, setMapping] = useState(false);
  const [duplicates, setDuplicates] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [relations, setRelations] = useState<{
    initial?: Transaction;
    initialTab?: "transfers" | "trash";
  } | null>(null);
  const [openingBaselines, setOpeningBaselines] = useState(false),
    [summary, setSummary] = useState(false);
  const [rules, setRules] = useState(false),
    [ruleSeed, setRuleSeed] = useState<Transaction | null>(null);
  const [kind, setKind] = useState<RegisterKind>("all"),
    [calendar, setCalendar] = useState(false),
    [day, setDay] = useState<string | null>(null);
  const [calendarAnchor, setCalendarAnchor] = useState<string | null>(null);
  const [daySheet, setDaySheet] = useState(false);
  const [picker, setPicker] = useState<"account" | "category" | null>(null),
    [detail, setDetail] = useState<Transaction | null>(null);
  const [optionResponse, setOptionResponse] = useState<{
    revision: number;
    data: { accounts: Account[]; categories: Category[] } | null;
  } | null>(null);
  const [rowDays, setRowDays] = useState<RegisterDayTotals>({});
  const [revision, setRevision] = useState(0);
  const options =
    optionResponse?.revision === revision ? optionResponse.data : undefined;
  const optionError = options === null;
  const anchor = searchFilter.from ?? searchFilter.to ?? today;
  const range = anchor ? monthRange(anchor) : null;
  const isMonth =
    range !== null &&
    searchFilter.from === range.from &&
    searchFilter.to === range.to;
  const summaryQuery = registerSummaryQuery(searchFilter, kind, reviewFilter);
  const totals = useRegisterTotals(manager, summaryQuery, revision);
  const shownMonth = calendarAnchor ?? anchor;
  const gridScope = calendarScope(searchFilter, shownMonth);
  const gridTotals = useRegisterTotals(
    manager,
    calendar &&
      !isMonth &&
      kind === "all" &&
      reviewFilter === "all" &&
      gridScope
      ? { ...gridScope, groupBy: "day" }
      : null,
    revision,
  );
  const displayedTotals = calendar && !isMonth ? gridTotals : totals;
  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      manager.accounts(true),
      manager.categories(true),
    ]).then(([a, c]) => {
      if (live)
        setOptionResponse({
          revision,
          data:
            a.status === "fulfilled" && c.status === "fulfilled"
              ? { accounts: a.value.items, categories: c.value.items }
              : null,
        });
    });
    return () => {
      live = false;
    };
  }, [manager, revision]);
  const alive = useRef(true);
  const pending = useRef<"first" | "more" | false>(false);
  const requestId = useRef(0);
  const visibility = useRef({ active: isActive, generation: 0 });
  useLayoutEffect(() => {
    visibility.current = {
      active: isActive,
      generation: visibility.current.generation + 1,
    };
    if (!isActive) {
      setCalendar(false);
      setCalendarAnchor(null);
      setDay(null);
      setDaySheet(false);
      setDetail(null);
      setPicker(null);
      setMenuOpen(false);
      setSearching(false);
    }
  }, [isActive]);
  async function load(
    next = false,
    filter = reviewFilter,
    selection = searchFilter,
    direction = kind,
    listVisible = !calendar,
    replacePending = false,
  ) {
    if (pending.current && !replacePending) return;
    const id = ++requestId.current;
    const current = () => alive.current && requestId.current === id;
    // 부분 검토 목록은 불명확한 수기 저장의 전체 목록 확인 증거가 아니다.
    const query = listQuery(selection, direction, filter, null);
    const isFullList =
      visibility.current.active &&
      listVisible &&
      !next &&
      Object.keys(query).length === 0;
    const listReceipt = isFullList ? onLoadStarted() : null;
    const started = visibility.current.generation;
    pending.current = next ? "more" : "first";
    setBusy(true);
    setError(null);
    if (!next) {
      setRows([]);
      setCursor(null);
    }
    try {
      const result = await manager.transactions(
        next ? (cursor ?? undefined) : undefined,
        query,
      );
      if (current()) {
        if (
          registerSummaryQuery(selection, direction, filter)?.groupBy === "none"
        ) {
          const daily = await prepareRegisterDays(
            manager,
            selection,
            result.items,
            next ? rowDays : {},
          );
          if (!current()) return;
          setRowDays(daily);
        } else if (!next) setRowDays({});
        setRows((previous) =>
          next ? mergePage(previous, result.items) : result.items,
        );
        setCursor(result.nextCursor);
        if (
          isFullList &&
          visibility.current.active &&
          started === visibility.current.generation
        )
          onLoaded(listReceipt);
      }
    } catch (cause) {
      if (current()) setError(errorMessage(cause));
    } finally {
      if (requestId.current === id) {
        pending.current = false;
        if (alive.current) setBusy(false);
      }
    }
  }
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      requestId.current++;
      pending.current = false;
    };
  }, []);
  function selectManagement(action: LedgerManagementAction) {
    setMenuOpen(false);
    if (pending.current) return;
    switch (action) {
      case "accounts":
      case "categories":
        setManaging(action);
        break;
      case "mapping":
        setMapping(true);
        break;
      case "duplicates":
        setDuplicates(true);
        break;
      case "rules":
        setRuleSeed(null);
        setRules(true);
        break;
      case "relations":
        setRelations({ initialTab: "transfers" });
        break;
      case "trash":
        setRelations({ initialTab: "trash" });
        break;
      case "opening-baselines":
        setOpeningBaselines(true);
        break;
      case "summary":
        setSummary(true);
        break;
      case "collector":
        onCollector();
        break;
      case "refresh":
        refresh();
        break;
      case "signOut":
        void manager.signOut();
        break;
    }
  }
  const renderRegisterRow = ({
    item,
    index,
  }: {
    item: Transaction;
    index: number;
  }) => {
    const label = transactionLabel(item);
    const group =
      !calendar &&
      (index === 0 || rows[index - 1]?.occurredOn !== item.occurredOn);
    const account = options?.accounts.find(
        (a) => a.id === item.accountId,
      )?.name,
      category = options?.categories.find((c) => c.id === item.categoryId);
    const parent =
      !calendar && category?.parentId
        ? options?.categories.find((c) => c.id === category.parentId)?.name
        : undefined;
    const categoryName = parent
      ? parent + " - " + category?.name
      : category?.name;
    return (
      <View>
        {group && (
          <View style={index > 0 ? styles.groupSeparation : undefined}>
            <RegisterDayHeading
              day={item.occurredOn}
              summary={
                summaryQuery?.groupBy === "none"
                  ? rowDays[item.occurredOn]
                  : totals
              }
              supported={!!summaryQuery}
            />
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          onPress={() => {
            if (!busy && !pending.current) setDetail(item);
          }}
          style={styles.row}
        >
          <View style={styles.nameBlock}>
            <Text figmaMetrics style={styles.name}>
              {item.counterpartyName ?? item.memo ?? label.title}
            </Text>
            <Text figmaMetrics style={styles.rowMeta}>
              <Text style={{ color: colors.text }}>
                {categoryName ?? (item.categoryId ? "분류" : "미분류")} ·{" "}
              </Text>
              {account ?? (item.accountId ? "계좌" : "계좌 미지정")}
            </Text>
          </View>
          <Text
            figmaMetrics
            style={[
              styles.amount,
              item.kind === "expense"
                ? styles.expenseAmount
                : {
                    color: label.amount.startsWith("+")
                      ? colors.primary
                      : "#C34343",
                  },
            ]}
          >
            {label.amount}
          </Text>
        </Pressable>
      </View>
    );
  };
  const needsReview = visibleReviewCount(rows);
  function choose(
    selection: SearchFilters,
    direction = kind,
    listVisible = !calendar,
  ) {
    if (pending.current) return;
    setSearchFilter(selection);
    setKind(direction);
    setDay(null);
    void load(false, reviewFilter, selection, direction, listVisible);
  }
  function refresh(replacePending = false) {
    if (!pending.current || replacePending) {
      setRevision((n) => n + 1);
      void load(
        false,
        reviewFilter,
        searchFilter,
        kind,
        !calendar,
        replacePending,
      );
    }
  }
  function move(by: number) {
    const base = calendar ? shownMonth : anchor;
    if (!base) return;
    const target = monthRange(base, by);
    if (calendar) setCalendarAnchor(target.from);
    choose(
      calendar && !isMonth ? searchFilter : { ...searchFilter, ...target },
    );
  }
  const previousDisabled =
    busy ||
    !shownMonth ||
    Boolean(
      calendar &&
      !isMonth &&
      searchFilter.from &&
      monthRange(shownMonth, -1).to < searchFilter.from,
    );
  const nextDisabled =
    busy ||
    !shownMonth ||
    Boolean(
      calendar &&
      !isMonth &&
      searchFilter.to &&
      monthRange(shownMonth, 1).from > searchFilter.to,
    );
  function optionName(
    list: { id: string; name: string }[] | undefined,
    ids: string[] | undefined,
    fallback: string,
  ) {
    return !ids?.length
      ? fallback
      : ids.length === 1
        ? (list?.find((row) => row.id === ids[0])?.name ?? "선택 1개")
        : `선택 ${ids.length}개`;
  }
  const failed = Boolean(
    error ||
    optionError ||
    (summaryQuery && totals === null) ||
    Object.values(rowDays).includes(null),
  );
  const reveal = useRegisterReveal({
    manager,
    active: isActive,
    revision,
    paging: pending.current === "more",
    ready:
      !busy && options !== undefined && (!summaryQuery || totals !== undefined),
    failed,
    protectedScreen: Boolean(
      editing ||
      review ||
      managing ||
      relations ||
      rules ||
      duplicates ||
      openingBaselines ||
      mapping ||
      summary,
    ),
    reload: () => refresh(true),
  });
  if (!reveal) return <TabLoadingFallback />;
  return (
    <View style={[common.page, { backgroundColor: colors.surface }]}>
      <FlatList
        importantForAccessibility={
          calendar && daySheet ? "no-hide-descendants" : "auto"
        }
        accessibilityElementsHidden={calendar && daySheet}
        data={calendar ? [] : rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={[common.container, styles.list]}
        refreshing={busy}
        onRefresh={() => refresh()}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topHeading}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="거래 입력 및 장부 관리"
                accessibilityHint="거래 종류, 기록 및 관리 메뉴를 엽니다"
                onPress={() => setMenuOpen(true)}
                disabled={busy}
                style={styles.titleTouch}
              >
                <Text
                  figmaMetrics
                  accessibilityRole="header"
                  style={styles.title}
                >
                  {calendar ? "거래 달력" : "거래 내역"}
                </Text>
              </Pressable>
              <View style={styles.monthStrip}>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={14}
                  accessibilityLabel="이전 달"
                  disabled={previousDisabled}
                  accessibilityState={{ disabled: previousDisabled }}
                  style={previousDisabled && styles.disabled}
                  onPress={() => move(-1)}
                >
                  <Image
                    accessible={false}
                    source={previousMonthIcon}
                    style={styles.monthIcon}
                  />
                </Pressable>
                <Text figmaMetrics style={styles.monthLabel}>
                  {calendar && shownMonth
                    ? dateTitle(shownMonth)
                    : isMonth && anchor
                      ? dateTitle(anchor)
                      : searchFilter.from || searchFilter.to
                        ? "지정 기간"
                        : "전체 기간"}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={14}
                  accessibilityLabel="다음 달"
                  disabled={nextDisabled}
                  accessibilityState={{ disabled: nextDisabled }}
                  style={nextDisabled && styles.disabled}
                  onPress={() => move(1)}
                >
                  <Image
                    accessible={false}
                    source={nextMonthIcon}
                    style={styles.monthIcon}
                  />
                </Pressable>
              </View>
            </View>
            {!anchor && (
              <Text style={common.secondary}>
                전체 기록을 표시해요. 달력은 기준 시간대를 설정하거나 검색에서
                날짜를 지정한 뒤 이용할 수 있어요.
              </Text>
            )}
            <View style={[styles.actions, styles.filters]}>
              <RegisterChip
                variant="filter"
                filterHeight={calendar ? 38 : 36}
                outlinedFilter={calendar || Boolean(picker)}
                label={
                  optionName(
                    options?.accounts,
                    searchFilter.accountIds,
                    "모든 계좌",
                  ) + (picker === "account" ? " ▴" : " ▾")
                }
                onPress={() => setPicker("account")}
                disabled={busy || !options}
              />
              <RegisterChip
                variant="filter"
                outlinedFilter={calendar || Boolean(picker)}
                label={
                  optionName(
                    options?.categories,
                    searchFilter.categoryIds,
                    "모든 분류",
                  ) + (picker === "category" ? " ▴" : " ▾")
                }
                onPress={() => setPicker("category")}
                disabled={busy || !options}
              />
            </View>
            {optionError ? (
              <Text style={common.secondary}>
                계좌·분류 이름을 불러오지 못했어요. 아래로 당겨 다시 조회하세요.
              </Text>
            ) : null}
            {kind === "all" && reviewFilter === "all" ? (
              <RegisterTotals summary={displayedTotals} />
            ) : (
              <Text style={styles.meta}>
                {kind === "all"
                  ? ""
                  : kind === "income"
                    ? "수입 · "
                    : "지출 · "}
                {reviewFilter !== "all" ? "정리 조건 · " : ""}조건에 맞는 거래만
                표시해요. 합계는 관리에서 조건을 해제하면 볼 수 있어요.
              </Text>
            )}
            {calendar && shownMonth && (
              <RegisterCalendar
                anchor={shownMonth}
                scope={searchFilter}
                summary={displayedTotals}
                day={day}
                onDay={(chosen) => {
                  if (!busy) {
                    setDay(chosen);
                    setDaySheet(true);
                  }
                }}
              />
            )}
            {notice}
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            {failed && (
              <Action
                label="다시 불러오기"
                action={() => refresh()}
                disabled={busy}
                secondary
              />
            )}
          </View>
        }
        ListEmptyComponent={
          calendar ? null : (
            <View style={styles.empty}>
              <Text style={common.body}>
                {busy
                  ? "거래 내역을 불러오고 있어요"
                  : error
                    ? "조회가 완료되지 않았어요"
                    : kind === "all" &&
                        reviewFilter === "all" &&
                        !Object.keys(searchFilter).length
                      ? "아직 기록된 거래가 없어요"
                      : "이 조건에 해당하는 거래가 없어요"}
              </Text>
              <Text style={common.secondary}>
                {busy
                  ? "서버에서 현재 장부를 확인하고 있어요."
                  : error
                    ? "새로고침을 눌러 다시 확인해 주세요."
                    : "PC와 같은 계정의 거래가 이곳에 표시돼요."}
              </Text>
            </View>
          )
        }
        renderItem={renderRegisterRow}
        ListFooterComponent={
          cursor && !calendar ? (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={[common.button, styles.more]}
              onPress={() => {
                void load(true);
              }}
            >
              <Text style={common.buttonText}>
                {busy ? "불러오는 중…" : "이전 거래 더 보기"}
              </Text>
            </Pressable>
          ) : undefined
        }
      />
      {!daySheet && (
        <RegisterTools
          hasMonth={Boolean(anchor)}
          busy={busy}
          calendar={calendar}
          onSearch={() => setSearching(true)}
          onCalendar={() => {
            if (pending.current || !anchor) return;
            setCalendar(!calendar);
            setCalendarAnchor(anchor);
            setDay(null);
            setDaySheet(false);
          }}
        />
      )}
      {calendar && day && daySheet && (
        <RegisterDaySheet
          key={day + ":" + revision}
          visible={!detail && !editing && !review && !relations && !rules}
          onClose={() => setDaySheet(false)}
          manager={manager}
          selection={searchFilter}
          direction={kind}
          review={reviewFilter}
          day={day}
          renderItem={renderRegisterRow}
          heading={
            <RegisterDayHeading
              day={day}
              supported={!!summaryQuery}
              summary={displayedTotals}
            />
          }
        />
      )}
      {picker && options && (
        <RegisterPicker
          title={picker === "account" ? "계좌 선택" : "대분류 선택"}
          selected={
            (picker === "account"
              ? searchFilter.accountIds
              : searchFilter.categoryIds) ?? []
          }
          options={
            picker === "account"
              ? options.accounts
              : options.categories.filter((c) => !c.parentId)
          }
          onClose={() => setPicker(null)}
          onSelect={(ids) => {
            const { accountIds, categoryIds, ...dates } = searchFilter;
            const a = picker === "account" ? ids : accountIds,
              c = picker === "category" ? ids : categoryIds;
            choose(
              {
                ...dates,
                ...(a?.length ? { accountIds: a } : {}),
                ...(c?.length ? { categoryIds: c } : {}),
              },
              kind,
            );
            setPicker(null);
          }}
        />
      )}
      {detail && (
        <Modal
          visible
          onRequestClose={() => setDetail(null)}
          animationType="slide"
        >
          <SafeAreaView style={common.page}>
            <ScrollView
              contentContainerStyle={[common.container, styles.detail]}
            >
              <View style={styles.titleRow}>
                <Text accessibilityRole="header" style={common.title}>
                  거래 상세
                </Text>
                <RegisterChip label="닫기" onPress={() => setDetail(null)} />
              </View>
              <TransactionRow
                row={detail}
                disabled={busy}
                onReview={() => {
                  if (!busy && !pending.current) {
                    setReview(detail);
                    setDetail(null);
                  }
                }}
                onEdit={() => {
                  if (!busy && !pending.current) {
                    setEditing(detail);
                    setDetail(null);
                  }
                }}
                onRelations={() => {
                  if (!busy && !pending.current) {
                    setRelations({ initial: detail });
                    setDetail(null);
                  }
                }}
              />
              {detail.memo && (
                <Text style={common.body}>메모 · {detail.memo}</Text>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
      {menuOpen && (
        <LedgerManagementMenu
          onClose={() => setMenuOpen(false)}
          onSelect={selectManagement}
          listControls={
            <View style={{ gap: 8 }}>
              <Action
                label={createLabel}
                action={() => {
                  setMenuOpen(false);
                  onCreate();
                }}
                disabled={busy}
              />
              <Text accessibilityRole="header" style={common.body}>
                거래 종류
              </Text>
              <View style={styles.actions}>
                {(["all", "income", "expense"] as const).map((t, i) => (
                  <RegisterChip
                    key={t}
                    label={["전체", "수입", "지출"][i]!}
                    selected={t === kind}
                    disabled={busy}
                    onPress={() => {
                      if (pending.current) return;
                      setMenuOpen(false);
                      choose(searchFilter, t);
                    }}
                  />
                ))}
              </View>
              <Text accessibilityRole="header" style={common.body}>
                정리 조건{needsReview ? ` · 현재 목록 ${needsReview}건` : ""}
              </Text>
              <TransactionReviewFilter
                value={reviewFilter}
                disabled={busy}
                onChange={(filter) => {
                  if (pending.current) return;
                  setMenuOpen(false);
                  if (filter === reviewFilter) return;
                  setReviewFilter(filter);
                  void load(false, filter);
                }}
              />
              <Action
                label="전체 기록 조회"
                secondary
                disabled={busy}
                action={() => {
                  if (pending.current) return;
                  setMenuOpen(false);
                  setReviewFilter("all");
                  setKind("all");
                  setDay(null);
                  setCalendar(false);
                  setSearchFilter({});
                  void load(false, "all", {}, "all", true);
                }}
              />
              <Text style={common.secondary}>
                저장 중 앱이 종료됐다면 전체 기록을 먼저 확인하세요.
              </Text>
            </View>
          }
        />
      )}
      {relations && (
        <LedgerRelationsScreen
          manager={manager}
          {...relations}
          onClose={() => {
            setRelations(null);
            refresh();
          }}
        />
      )}
      {openingBaselines && (
        <OpeningBaselinesScreen
          manager={manager}
          onClose={() => {
            setOpeningBaselines(false);
            onReferencesChanged();
            refresh();
          }}
        />
      )}
      {summary && (
        <LedgerSummaryScreen
          manager={manager}
          onClose={() => setSummary(false)}
        />
      )}
      {review && (
        <TransactionTimeReviewScreen
          row={review}
          manager={manager}
          onClose={() => {
            setReview(null);
            refresh();
          }}
          onSaved={() => {
            setReview(null);
            refresh();
          }}
        />
      )}
      {mapping && (
        <SourceMappingsScreen
          model={references.sourceMappings()}
          manager={manager}
          onClose={() => setMapping(false)}
        />
      )}
      {rules && (
        <ClassificationRulesScreen
          model={references.classificationRules()}
          manager={manager}
          {...(ruleSeed ? { initial: ruleSeed } : {})}
          onClose={() => {
            setRules(false);
            setRuleSeed(null);
          }}
        />
      )}
      {duplicates && (
        <NotificationReviewsScreen
          manager={manager}
          onClose={() => {
            setDuplicates(false);
            refresh();
          }}
        />
      )}
      {editing && (
        <TransactionEditScreen
          key={`${editing.id}:${editing.version}`}
          row={editing}
          manager={manager}
          onCreateRule={(row) => {
            setEditing(null);
            setRuleSeed(row);
            setRules(true);
          }}
          onClose={() => {
            setEditing(null);
            refresh();
          }}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {managing && (
        <ReferenceManagementScreen
          key={managing}
          model={references.get(managing)}
          onClose={() => {
            setManaging(null);
            onReferencesChanged();
            refresh();
          }}
        />
      )}
      {searching && (
        <TransactionFilterScreen
          manager={manager}
          value={searchFilter}
          onClose={() => setSearching(false)}
          onApply={(value) => {
            if (pending.current) return;
            setSearching(false);
            setCalendar(false);
            choose(value, kind, true);
          }}
        />
      )}
    </View>
  );
}
/** @param row 서버의 한 거래. 미지정/미분류를 숨기거나 임의 카테고리로 대신하지 않는다. */
function TransactionRow({
  row,
  disabled,
  onReview,
  onEdit,
  onRelations,
}: {
  row: Transaction;
  disabled: boolean;
  onReview(): void;
  onEdit(): void;
  onRelations(): void;
}) {
  const label = transactionLabel(row);
  const editLabel = !row.counterpartyName
    ? "거래 상대명 보완"
    : row.accountId === null || row.categoryId === null
      ? "계좌·카테고리 정리"
      : "거래 상세·편집";
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.name}>{label.title}</Text>
      <View style={styles.details}>
        <Text style={common.secondary}>{label.detail}</Text>
        <Text
          style={[
            styles.amount,
            row.kind === "expense" && styles.expenseAmount,
          ]}
        >
          {label.amount}
        </Text>
      </View>
      {label.unassigned ? (
        <Text style={styles.status}>{label.unassigned}</Text>
      ) : null}
      {(row.kind === "income" || row.kind === "expense") && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label.title} 거래 시각 확인 또는 수정`}
          disabled={disabled}
          accessibilityState={{ disabled }}
          style={common.textButton}
          onPress={onReview}
        >
          <Text style={common.link}>
            {row.time?.source === "device_received"
              ? "시각 확인하기"
              : "시각 수정"}
          </Text>
        </Pressable>
      )}
      {(row.kind === "income" || row.kind === "expense") && (
        <Action
          label="이체·환불 연결 / 삭제"
          secondary
          disabled={disabled}
          action={onRelations}
        />
      )}
      {(row.kind === "income" || row.kind === "expense") && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label.title} · ${editLabel}`}
          disabled={disabled}
          accessibilityState={{ disabled }}
          style={common.textButton}
          onPress={onEdit}
        >
          <Text style={common.link}>{editLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}
function RegisterTools({
  hasMonth,
  busy,
  calendar,
  onSearch,
  onCalendar,
}: {
  hasMonth: boolean;
  busy: boolean;
  calendar: boolean;
  onSearch(): void;
  onCalendar(): void;
}) {
  return (
    <View style={[common.container, styles.tools]} pointerEvents="box-none">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={calendar ? "거래 목록 보기" : "거래 달력 열기"}
        hitSlop={2}
        disabled={busy || !hasMonth}
        accessibilityState={{ disabled: busy || !hasMonth }}
        style={styles.floatingTouch}
        onPress={onCalendar}
      >
        <View style={[styles.floating, (busy || !hasMonth) && styles.disabled]}>
          <Image
            source={calendar ? registerListIcon : registerCalendarIcon}
            accessible={false}
            style={calendar ? styles.listIcon : styles.calendarIcon}
          />
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="거래 상세 검색"
        hitSlop={2}
        disabled={busy}
        accessibilityState={{ disabled: busy }}
        style={styles.floatingTouch}
        onPress={onSearch}
      >
        <View style={[styles.floating, styles.search, busy && styles.disabled]}>
          <Image
            source={registerSearchIcon}
            accessible={false}
            style={{ width: 26, height: 26 }}
          />
        </View>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  header: { paddingTop: 0, paddingBottom: 0, gap: 0 },
  topHeading: {
    marginTop: 28,
    paddingHorizontal: 18,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    minHeight: 40,
  },
  titleTouch: { minWidth: 120, minHeight: 40, flexGrow: 1 },
  title: {
    fontSize: 30,
    lineHeight: 36,
    includeFontPadding: false,
    fontWeight: "700",
    color: colors.text,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  filters: {
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: "flex-start",
  },
  list: { paddingHorizontal: 0, paddingBottom: 116 },
  tools: {
    position: "absolute",
    bottom: 42,
    left: 0,
    right: 0,
    flexDirection: "row",
    gap: 12,
    justifyContent: "flex-end",
    paddingHorizontal: 18,
  },
  floatingTouch: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  floating: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  listIcon: { width: 24, height: 24 },
  calendarIcon: { width: 19, height: 20 },
  disabled: { opacity: 0.6 },
  search: { backgroundColor: colors.primary },
  groupSeparation: { borderTopWidth: 12, borderTopColor: colors.background },
  monthStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 40,
    justifyContent: "flex-end",
    paddingHorizontal: 0,
  },
  monthLabel: {
    fontSize: 20,
    lineHeight: 30,
    includeFontPadding: false,
    fontWeight: "500",
    color: colors.text,
  },
  monthIcon: { width: 20, height: 20 },
  rowMeta: {
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    color: colors.secondary,
  },
  meta: { color: colors.secondary, fontSize: 12, lineHeight: 14 },
  nameBlock: { flexGrow: 1, flexShrink: 1, minWidth: 90, gap: 4 },
  detail: { gap: 16, paddingVertical: 20 },
  row: {
    backgroundColor: colors.surface,
    borderColor: colors.outline,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    minHeight: 64,
    paddingVertical: 12,
    gap: 12,
  },
  name: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
    color: colors.text,
  },
  details: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  expenseAmount: { color: cashFlowInk.expenseKrw },
  amount: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  status: { fontSize: 12, lineHeight: 18, color: colors.secondary },
  empty: { gap: 12, paddingVertical: 48, paddingHorizontal: 18 },
  error: { ...common.error, marginBottom: 16 },
  more: { marginTop: 16 },
});
