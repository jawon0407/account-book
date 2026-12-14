import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { OpeningBaselinesRepository } from "../../apps/api/src/accounts/opening-baselines.repository.js";
import { LedgerSummaryRepository } from "../../apps/api/src/transactions/ledger-summary.repository.js";
import { LedgerRelationsRepository } from "../../apps/api/src/ledger-relations/ledger-relations.repository.js";
import { TransactionsRepository } from "../../apps/api/src/transactions/transactions.repository.js";
import { ProfilesRepository } from "../../apps/api/src/profiles/profiles.repository.js";
import {
  openCoreDatabase,
  CORE_URL,
  asCoreRole,
  type CoreDatabase,
} from "./support/core-database.js";
import { seedUser, seedAccount, seedCategory } from "./support/core-fixtures.js";
import type { Transaction } from "@account-book/contracts";
let db: CoreDatabase,
  pool: Pool,
  opening: OpeningBaselinesRepository,
  summary: LedgerSummaryRepository,
  relations: LedgerRelationsRepository,
  transactions: TransactionsRepository,
  profiles: ProfilesRepository;
beforeAll(async () => {
  db = await openCoreDatabase();
  const secret = randomBytes(24).toString("hex");
  await db.admin.query(
    `create role summary_api_runner login password '${secret}' in role app_api`,
  );
  const url = new URL(CORE_URL);
  url.username = "summary_api_runner";
  url.password = secret;
  pool = new Pool({ connectionString: url.href, max: 4 });
  const database = new UserDatabase(pool);
  opening = new OpeningBaselinesRepository(database);
  summary = new LedgerSummaryRepository(database);
  relations = new LedgerRelationsRepository(database);
  transactions = new TransactionsRepository(database);
  profiles = new ProfilesRepository(database);
});
afterAll(async () => {
  await pool?.end();
  if (db) {
    await db.admin.query("drop role summary_api_runner");
    await db.close();
  }
});
async function setup() {
  const user = await seedUser(db.admin);
  await profiles.update(user, {
    expectedVersion: 1,
    residenceCountry: "KR",
    ledgerTimeZone: "Asia/Seoul",
  });
  return { user, account: await seedAccount(db.admin, user) };
}
function record(
  user: string,
  account: string,
  kind: "income" | "expense",
  amount: number,
  date = "2026-10-01",
  at?: string,
) {
  return transactions.create(user, {
    accountId: account,
    type: kind,
    amountKrw: amount,
    occurredOn: date,
    idempotencyKey: randomUUID(),
    ...(at
      ? {
          time: {
            occurredAt: at,
            precision: "millisecond" as const,
            sourceTimeZone: "Asia/Seoul",
          },
        }
      : {}),
  });
}
const refs = (...rows: Transaction[]) =>
  rows.map((row) => ({ id: row.id, expectedVersion: row.version }));
describe("opening baselines and period statistics real DB", () => {
  it("separates unset from zero, persists clear versions, and never creates income", async () => {
    const { user, account } = await setup();
    expect(await opening.get(user, account)).toMatchObject({
      amountKrw: null,
      version: 0,
      recordedBalanceKrw: null,
    });
    const value = {
      expectedVersion: 0,
      amountKrw: 0,
      referenceAt: "2026-10-01T00:00:00.000Z",
      timeZone: "Asia/Seoul",
    };
    expect(await opening.save(user, account, value)).toMatchObject({
      amountKrw: 0,
      version: 1,
      recordedBalanceKrw: 0,
    });
    expect((await summary.get(user, {})).totals).toMatchObject({
      count: 0,
      incomeKrw: 0,
      netConsumptionKrw: 0,
    });
    await expect(opening.save(user, account, value)).rejects.toMatchObject({
      status: 409,
    });
    expect(
      await opening.save(user, account, {
        expectedVersion: 1,
        amountKrw: null,
        referenceAt: null,
        timeZone: null,
      }),
    ).toMatchObject({ amountKrw: null, version: 2 });
  });
  it("calculates only later recorded changes and refuses foreign/archived/future writes", async () => {
    const a = await setup(),
      b = await setup();
    await record(
      a.user,
      a.account,
      "income",
      100,
      "2026-10-01",
      "2026-09-30T22:00:00.000Z",
    );
    await record(
      a.user,
      a.account,
      "expense",
      30,
      "2026-10-01",
      "2026-10-01T01:00:00.000Z",
    );
    const value = {
      expectedVersion: 0,
      amountKrw: 100,
      referenceAt: "2026-10-01T00:00:00.000Z",
      timeZone: "Asia/Seoul",
    };
    expect(await opening.save(a.user, a.account, value)).toMatchObject({
      recordedNetChangeKrw: -30,
      recordedBalanceKrw: 70,
    });
    await expect(opening.get(b.user, a.account)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      opening.save(a.user, a.account, {
        ...value,
        referenceAt: "2099-01-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ status: 400 });
    await db.admin.query(
      "update finance.accounts set archived_at=clock_timestamp() where id=$1",
      [a.account],
    );
    await expect(
      opening.save(a.user, a.account, { ...value, expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("does not guess whether date-only or low-precision boundary transactions were already in the baseline", async () => {
    const a = await setup();
    await record(a.user, a.account, "expense", 20);
    await transactions.create(a.user, {
      accountId: a.account,
      type: "expense",
      amountKrw: 10,
      occurredOn: "2026-10-01",
      idempotencyKey: randomUUID(),
      time: {
        occurredAt: "2026-10-01T00:00:00.000Z",
        precision: "minute",
        sourceTimeZone: "Asia/Seoul",
      },
    });
    const result = await opening.save(a.user, a.account, {
      expectedVersion: 0,
      amountKrw: 100,
      referenceAt: "2026-10-01T00:00:30.000Z",
      timeZone: "Asia/Seoul",
    });
    expect(result).toMatchObject({
      recordedBalanceKrw: null,
      uncertainTransactionCount: 2,
      recordedNetChangeKrw: 0,
    });
  });
  it("uses real transfer legs in cash totals but excludes only principal from consumption", async () => {
    const a = await setup(),
      other = await seedAccount(db.admin, a.user);
    const expense = await record(a.user, a.account, "expense", 10500),
      income = await record(a.user, other, "income", 10000);
    await relations.createTransfer(a.user, {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 10000,
    });
    expect((await summary.get(a.user, {})).totals).toMatchObject({
      count: 2,
      incomeKrw: 10000,
      expenseKrw: 10500,
      netChangeKrw: -500,
      transferInKrw: 10000,
      transferOutKrw: 10000,
      expenseExcludingTransfersKrw: 500,
      incomeExcludingTransfersAndReturnsKrw: 0,
      netConsumptionKrw: 500,
    });
    expect(
      (await summary.get(a.user, { accountIds: [a.account] })).totals,
    ).toMatchObject({
      incomeKrw: 0,
      expenseKrw: 10500,
      netChangeKrw: -10500,
      expenseExcludingTransfersKrw: 500,
      netConsumptionKrw: 500,
    });
  });
  it("keeps cross-month N:M refunds on receipt dates without multiplying cash and splits optional compensation", async () => {
    const a = await setup(),
      e1 = await record(a.user, a.account, "expense", 100),
      e2 = await record(a.user, a.account, "expense", 100),
      income = await record(a.user, a.account, "income", 250, "2026-11-01");
    await relations.createPurchase(a.user, {
      title: "구매 묶음",
      transactions: refs(e1, e2, income),
      allocations: [
        {
          expenseTransactionId: e1.id,
          incomeTransactionId: income.id,
          amountKrw: 100,
          component: "refund",
        },
        {
          expenseTransactionId: e2.id,
          incomeTransactionId: income.id,
          amountKrw: 100,
          component: "refund",
        },
        {
          expenseTransactionId: e2.id,
          incomeTransactionId: income.id,
          amountKrw: 50,
          component: "compensation",
        },
      ],
      excessCompensationConfirmed: true,
    });
    const all = await summary.get(a.user, {});
    expect(all.totals).toMatchObject({
      count: 3,
      incomeKrw: 250,
      expenseKrw: 200,
      linkedReturnKrw: 200,
      compensationKrw: 50,
      incomeExcludingTransfersAndReturnsKrw: 50,
      netConsumptionKrw: 0,
    });
    expect(
      all.buckets.map((b) => [b.key, b.totals.incomeKrw, b.totals.expenseKrw, b.totals.netConsumptionKrw]),
    ).toEqual([
      ["2026-10", 0, 200, 200],
      ["2026-11", 250, 0, -200],
    ]);
    expect(
      (await summary.get(a.user, { from: "2026-11-01", to: "2026-11-01" }))
        .totals,
    ).toMatchObject({ expenseKrw: 0, linkedReturnKrw: 200, netConsumptionKrw: -200 });
    const trash = await relations.deleteBundle(
      a.user,
      await relations.previewTrash(a.user, e1.id),
    );
    expect((await summary.get(a.user, {})).totals).toMatchObject({ count: 0, netConsumptionKrw: 0 });
    await relations.restoreBundle(a.user, trash.id, { expectedVersion: 1 });
    expect((await summary.get(a.user, {})).totals).toMatchObject({ incomeKrw: 250, netConsumptionKrw: 0 });
  });
  it("reopens and edits a four-way refund across year/week boundaries without multiplying cash", async () => {
    const { user, account: a } = await setup();
    const b = await seedAccount(db.admin, user);
    const expenseCat = await seedCategory(db.admin, user, "expense");
    const incomeCat = await seedCategory(db.admin, user, "income");
    const member = (type: "expense" | "income", amountKrw: number, accountId: string, occurredOn: string) =>
      transactions.create(user, {
        type, amountKrw, accountId, occurredOn, categoryId: type === "expense" ? expenseCat : incomeCat,
        idempotencyKey: randomUUID(),
      });
    const e1 = await member("expense", 20000, a, "2025-12-28");
    const e2 = await member("expense", 10000, b, "2025-12-29");
    const i1 = await member("income", 5000, a, "2026-01-02");
    const i2 = await member("income", 27000, b, "2026-01-05");
    const members = refs(e1, e2, i1, i2);
    const allocations = [
      { expenseTransactionId: e1.id, incomeTransactionId: i1.id, amountKrw: 5000, component: null },
      { expenseTransactionId: e1.id, incomeTransactionId: i2.id, amountKrw: 15000, component: null },
      { expenseTransactionId: e2.id, incomeTransactionId: i2.id, amountKrw: 10000, component: null },
    ];
    const group = await relations.createPurchase(user, {
      title: "연도 경계 분할 구매", transactions: members, allocations, excessCompensationConfirmed: false,
    });
    const before = await relations.getPurchase(user, group.id);
    const fourth = { expenseTransactionId: e1.id, incomeTransactionId: i2.id, amountKrw: 2000, component: "compensation" as const };
    const edit = {
      title: before.title, transactions: refs(...before.transactions), allocations: [...allocations, fourth],
      previousTransactions: refs(...before.transactions), expectedVersion: before.version, excessCompensationConfirmed: true,
    };
    await expect(relations.updatePurchase(user, group.id, { ...edit, excessCompensationConfirmed: false })).rejects.toMatchObject({ status: 400 });
    await relations.updatePurchase(user, group.id, edit);
    const reopened = await relations.getPurchase(user, group.id);
    expect(reopened.version).toBe(before.version + 1);
    expect(reopened.allocations).toHaveLength(4);
    expect(reopened.allocations).toEqual(expect.arrayContaining([...allocations, fourth]));
    expect(reopened.transactions).toHaveLength(4);
    for (const { id, amountKrw, occurredOn } of [e1, e2, i1, i2])
      expect(reopened.transactions).toContainEqual(expect.objectContaining({ id, amountKrw, occurredOn }));

    const selection = { accountIds: [a, b], categoryIds: [expenseCat, incomeCat] };
    const weeks = await summary.get(user, { ...selection, groupBy: "week" });
    expect(weeks.totals).toMatchObject({ count: 4, expenseKrw: 30000, incomeKrw: 32000, linkedReturnKrw: 30000, compensationKrw: 2000, netChangeKrw: 2000, netConsumptionKrw: 0 });
    const netByBucket = (s: typeof weeks) => s.buckets.map(({ key, totals }) => [key, totals.netConsumptionKrw]);
    expect(netByBucket(weeks)).toEqual([["2025-12-22", 20000], ["2025-12-29", 5000], ["2026-01-05", -25000]]);
    expect(netByBucket(await summary.get(user, { ...selection, groupBy: "year" }))).toEqual([["2025", 30000], ["2026", -30000]]);
    const range = { from: "2025-12-29", to: "2026-01-02" };
    expect(netByBucket(await summary.get(user, { ...selection, ...range, groupBy: "day" }))).toEqual([["2025-12-29", 10000], ["2026-01-02", -5000]]);
    expect((await summary.get(user, { ...range, accountIds: [b], categoryIds: [incomeCat] })).totals.count).toBe(0);
  });
  it("counts unspecified allocations as returns and applies account/category filters to the actual matching leg", async () => {
    const a = await setup(), other = await seedAccount(db.admin, a.user);
    const expenseCategory = await seedCategory(db.admin, a.user, "expense"), incomeCategory = await seedCategory(db.admin, a.user, "income");
    const expense = await transactions.create(a.user, { accountId: a.account, categoryId: expenseCategory, type: "expense", amountKrw: 100, occurredOn: "2026-10-01", idempotencyKey: randomUUID() });
    const income = await transactions.create(a.user, { accountId: other, categoryId: incomeCategory, type: "income", amountKrw: 130, occurredOn: "2026-11-01", idempotencyKey: randomUUID() });
    await relations.createPurchase(a.user, {
      title: "선택적 환불 구분", transactions: refs(expense, income), excessCompensationConfirmed: true,
      allocations: [
        { expenseTransactionId: expense.id, incomeTransactionId: income.id, amountKrw: 60 },
        { expenseTransactionId: expense.id, incomeTransactionId: income.id, amountKrw: 40, component: "refund" },
        { expenseTransactionId: expense.id, incomeTransactionId: income.id, amountKrw: 30, component: "compensation" },
      ],
    });
    expect((await summary.get(a.user, { groupBy: "none" })).totals).toMatchObject({ count: 2, expenseKrw: 100, incomeKrw: 130, linkedReturnKrw: 100, compensationKrw: 30, netChangeKrw: 30, netConsumptionKrw: 0 });
    expect((await summary.get(a.user, { accountIds: [a.account], categoryIds: [expenseCategory] })).totals).toMatchObject({ count: 1, expenseKrw: 100, incomeKrw: 0, linkedReturnKrw: 0, netConsumptionKrw: 100 });
    const refunds = await summary.get(a.user, { accountIds: [other], categoryIds: [incomeCategory], from: "2026-11-01", to: "2026-11-01", groupBy: "category" });
    expect(refunds.totals).toMatchObject({ count: 1, expenseKrw: 0, incomeKrw: 130, linkedReturnKrw: 100, compensationKrw: 30, netConsumptionKrw: -100 });
    expect(refunds.buckets.map(bucket => [bucket.key, bucket.totals.netConsumptionKrw])).toEqual([[incomeCategory, -100]]);
    expect((await summary.get(a.user, { accountIds: [a.account], categoryIds: [incomeCategory] })).totals).toMatchObject({ count: 0, netConsumptionKrw: 0 });
  });
  it("supports Monday week buckets and refuses silent truncation beyond 366 groups", async () => {
    const a = await setup();
    await record(a.user, a.account, "expense", 1, "2026-11-01");
    await record(a.user, a.account, "expense", 1, "2026-11-02");
    expect(
      (await summary.get(a.user, { groupBy: "week" })).buckets.map(
        (b) => b.key,
      ),
    ).toEqual(["2026-10-26", "2026-11-02"]);
    await db.admin.query(
      "insert into finance.transaction_history(user_id,account_id,kind,amount_krw,occurred_on) select $1,$2,'expense',1,date '2020-01-01'+n from generate_series(0,366) n",
      [a.user, a.account],
    );
    await expect(summary.get(a.user, { groupBy: "day" })).rejects.toMatchObject(
      { status: 400 },
    );
    expect((await summary.get(a.user, { groupBy: "none" })).totals.count).toBe(
      369,
    );
  });
  it("checks safe integer totals rather than returning rounded currency", async () => {
    const a = await setup();
    await record(a.user, a.account, "expense", Number.MAX_SAFE_INTEGER);
    await record(a.user, a.account, "expense", 1);
    await expect(summary.get(a.user, {})).rejects.toMatchObject({
      status: 400,
    });
  });
  it.each([
    "anon",
    "authenticated",
    "service_role",
    "app_session_bff",
  ] as const)("denies baseline table to %s", async (role) => {
    await expect(
      asCoreRole(db.admin, role, undefined, () =>
        db.admin.query("select * from finance.account_opening_baselines"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
