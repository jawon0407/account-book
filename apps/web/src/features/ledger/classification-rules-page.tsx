"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_CLASSIFICATION_RULES, type ClassificationRuleSave, type Account, type Category } from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys, resourceQuery } from "./query-options.js";
import { Feedback, Loading } from "./feedback.js";
import { LedgerDialog } from "./dialog.js";
import { ClassificationRuleForm } from "./classification-rule-form.js";
import styles from "./ledger.module.css";
export function ClassificationRulesPage() {
  const api = useLedgerApi(), user = useLedgerUser(), client = useQueryClient();
  const [draft, setDraft] = useState<ClassificationRuleSave | null>(null), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const rules = useQuery({ queryKey: [...coreKeys(user), "classification-rules"], queryFn: ({ signal }) => api.classificationRules.list(signal), retry: false, gcTime: 0 });
  const accounts = useQuery(resourceQuery(user, "accounts", true, api)), categories = useQuery(resourceQuery(user, "categories", true, api));
  const save = useMutation({ mutationFn: (value: ClassificationRuleSave) => api.classificationRules.save(value), retry: false });
  const loading = rules.isPending || accounts.isPending || categories.isPending, failed = rules.isError || accounts.isError || categories.isError;
  function refresh() { void client.invalidateQueries({ queryKey: coreKeys(user) }); }
  function close() { if (!pending) { setDraft(null); refresh(); } }
  return <>
    <div className={styles.heading}><div><h1>선택형 자동분류</h1><p>직접 켠 규칙만 새 알림 거래에 적용해요. 과거 기록·수기 편집·중복 후보 수동 확정은 바꾸지 않아요. 여러 분류가 맞으면 미분류로 남겨요.</p></div></div>
    {message && <Feedback message={message} />}
    <section className={styles.panel} aria-label="분류 규칙 목록">
      <div className={styles.toolbar}><h2>내 규칙</h2><button className={styles.button} disabled={loading || !!draft} onClick={refresh}>목록 새로고침</button><button className={styles.primary} disabled={loading || failed || !!draft || (rules.data?.items.length ?? 0) >= MAX_CLASSIFICATION_RULES} onClick={() => { setMessage(""); setDraft({ id: crypto.randomUUID(), expectedVersion: 0, name: "", enabled: false, kind: "expense", categoryId: "", counterparties: [""], accountId: null, sourceApp: null, minAmount: null, maxAmount: null, weekdays: [], startTime: null, endTime: null }); }}>새 규칙 만들기</button></div>
      {loading ? <Loading /> : failed ? <Feedback error message="규칙과 선택 항목을 불러오지 못했어요. 새로고침해 주세요." /> : <ul className={styles.managementList}>{rules.data?.items.map(row => <li key={row.id}>
        <h3>{row.name} · {row.enabled ? "사용" : "사용 안 함"}</h3><p>{row.counterparties.join(" / ")} → {categories.data?.items.find(c => c.id === row.categoryId)?.name ?? "분류 확인 필요"}</p>
        <button className={styles.button} onClick={() => { const { version, updatedAt: _at, ...fields } = row; void _at; setMessage(""); setDraft({ ...fields, expectedVersion: version }); }}>규칙 수정</button>
      </li>)}</ul>}
      {!loading && !failed && !rules.data?.items.length && <p className={styles.empty}>저장한 규칙이 없어요. 새 규칙은 기본 꺼짐이며 최대 100개예요.</p>}
    </section>
    {draft && <LedgerDialog title="자동분류 규칙 편집" onClose={close}><ClassificationRuleForm initial={draft} accounts={(accounts.data?.items ?? []) as Account[]} categories={(categories.data?.items ?? []) as Category[]} onSave={value => save.mutateAsync(value)} onPending={setPending} onClose={close} onSaved={() => { setDraft(null); setMessage("규칙을 저장했어요. 앞으로 접수되는 알림에만 적용됩니다."); refresh(); }} /></LedgerDialog>}
  </>;
}
