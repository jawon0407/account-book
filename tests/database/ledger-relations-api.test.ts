import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "@account-book/contracts";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { TransactionsRepository } from "../../apps/api/src/transactions/transactions.repository.js";
import { LedgerRelationsRepository } from "../../apps/api/src/ledger-relations/ledger-relations.repository.js";
import {
  CORE_URL,
  openCoreDatabase,
  type CoreDatabase,
} from "./support/core-database.js";
import {
  seedAccount,
  seedCategory,
  seedUser,
} from "./support/core-fixtures.js";

describe("ledger relations with real RLS and atomic recovery", () => {
  let db: CoreDatabase,
    pool: Pool,
    transactions: TransactionsRepository,
    relations: LedgerRelationsRepository;
  beforeAll(async () => {
    db = await openCoreDatabase();
    const password = randomBytes(24).toString("hex");
    await db.admin.query(
      `create role relation_api_runner login password '${password}' in role app_api`,
    );
    const url = new URL(CORE_URL);
    url.username = "relation_api_runner";
    url.password = password;
    pool = new Pool({ connectionString: url.href, max: 4 });
    const database = new UserDatabase(pool);
    transactions = new TransactionsRepository(database);
    relations = new LedgerRelationsRepository(database);
  });
  afterAll(async () => {
    await pool?.end();
    if (db) {
      await db.admin.query("drop role relation_api_runner");
      await db.close();
    }
  });
  /** @returns Isolated owner and two accounts. */
  async function setup() {
    const user = await seedUser(db.admin);
    return {
      user,
      accounts: [
        await seedAccount(db.admin, user),
        await seedAccount(db.admin, user),
      ],
    };
  }
  /** @param a Fixture. @param kind Real direction. @param amount Real movement. @param index Account index. @param date Original ledger date. */
  function create(
    a: Awaited<ReturnType<typeof setup>>,
    kind: "income" | "expense",
    amount: number,
    index = 0,
    date = "2026-10-01",
  ) {
    return transactions.create(a.user, {
      type: kind,
      amountKrw: amount,
      accountId: a.accounts[index],
      occurredOn: date,
      idempotencyKey: randomUUID(),
    });
  }
  /** @param rows Current transaction snapshots. @returns Exact expected versions. */
  function refs(...rows: Transaction[]) {
    return rows.map((row) => ({ id: row.id, expectedVersion: row.version }));
  }
  /** @param expense Purchase expense. @param income Refund receipt. @param amount Allocation. */
  function allocation(
    expense: Transaction,
    income: Transaction,
    amount: number,
  ) {
    return {
      expenseTransactionId: expense.id,
      incomeTransactionId: income.id,
      amountKrw: amount,
    };
  }
  it("pages lightweight owner-scoped purchases and trash after cursor rows are unlinked or restored", async () => {
    const a = await setup(), b = await setup();
    const groups = [];
    for (let index = 0; index < 3; index++) {
      const expense = await create(a, "expense", 100 + index);
      groups.push(await relations.createPurchase(a.user, { title: "페이지 " + index, transactions: refs(expense), allocations: [], excessCompensationConfirmed: false }));
    }
    const first = await relations.listPurchases(a.user, { limit: 1 });
    expect(first.items).toHaveLength(1); expect(first.items[0]).not.toHaveProperty("transactions");
    expect(first.nextCursor).toBe(first.items[0]!.id);
    const detail = await relations.getPurchase(a.user, first.items[0]!.id);
    await expect(relations.getPurchase(b.user, detail.id)).rejects.toMatchObject({ status: 404 });
    expect((await relations.listPurchases(b.user, { transactionId: detail.transactions[0]!.id })).items).toEqual([]);
    expect((await relations.listPurchases(a.user, { transactionId: detail.transactions[0]!.id })).items.map(row => row.id)).toEqual([detail.id]);
    await relations.unlinkPurchase(a.user, detail.id, { expectedVersion: detail.version, transactions: refs(...detail.transactions) });
    const second = await relations.listPurchases(a.user, { limit: 2, cursor: first.nextCursor! });
    expect(second.items.map(row => row.id)).toEqual(groups.filter(row => row.id !== detail.id).map(row => row.id).sort());
    expect(second.nextCursor).toBeNull();
    for (const group of groups) await relations.deleteBundle(a.user, await relations.previewTrash(a.user, group.transactions[0]!.id));
    const trash = await relations.listTrash(a.user, { limit: 1 });
    expect(trash.items).toHaveLength(1); expect(trash.items[0]).not.toHaveProperty("transactions");
    const batch = await relations.getTrash(a.user, trash.items[0]!.id);
    await expect(relations.getTrash(b.user, batch.id)).rejects.toMatchObject({ status: 404 });
    await relations.restoreBundle(a.user, batch.id, { expectedVersion: batch.version });
    await expect(relations.getTrash(a.user, batch.id)).rejects.toMatchObject({ status: 404 });
    const rest = await relations.listTrash(a.user, { limit: 2, cursor: trash.nextCursor! });
    expect(rest.items).toHaveLength(2); expect(rest.nextCursor).toBeNull();
    expect((await relations.listTrash(b.user)).items).toEqual([]);
  });
  it("pages transfer headers and filters a transaction without loading every pair", async () => {
    const a = await setup(), b = await setup();
    const links = [];
    for (let index = 0; index < 2; index++) {
      const expense = await create(a, "expense", 101), income = await create(a, "income", 100, 1);
      links.push(await relations.createTransfer(a.user, { expense: refs(expense)[0]!, income: refs(income)[0]!, principalKrw: 100 }));
    }
    const page = await relations.listTransfers(a.user, { limit: 1 });
    expect(page.items[0]).not.toHaveProperty("transactions"); expect(page.items[0]?.feeKrw).toBe(1);
    const next = await relations.listTransfers(a.user, { limit: 1, cursor: page.nextCursor! });
    expect(new Set([...page.items, ...next.items].map(row => row.id)).size).toBe(2); expect(next.nextCursor).toBeNull();
    const link = links[0]!;
    expect((await relations.listTransfers(a.user, { transactionId: link.incomeTransactionId })).items.map(row => row.id)).toEqual([link.id]);
    expect((await relations.getTransfer(a.user, link.id)).transactions).toHaveLength(2);
    await expect(relations.getTransfer(b.user, link.id)).rejects.toMatchObject({ status: 404 });
  });
  it("links existing movements across different dates, preserving fee residual and real amounts", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100500),
      income = await create(a, "income", 100000, 1, "2026-11-01");
    const link = await relations.createTransfer(a.user, {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 100000,
    });
    expect(link).toMatchObject({
      principalKrw: 100000,
      feeKrw: 500,
      version: 1,
    });
    expect(
      link.transactions.map((row) => [
        row.id,
        row.kind,
        row.amountKrw,
        row.occurredOn,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [expense.id, "expense", 100500, "2026-10-01"],
        [income.id, "income", 100000, "2026-11-01"],
      ]),
    );
    expect((await transactions.list(a.user, {})).items).toHaveLength(2);
    await expect(
      relations.createTransfer(a.user, {
        expense: refs(expense)[0]!,
        income: refs(income)[0]!,
        principalKrw: 100000,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("rejects missing/foreign, same-account, wrong-direction and mismatched-principal links", async () => {
    const a = await setup(),
      b = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 100),
      foreign = await create(b, "income", 100);
    const base = {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 100,
    };
    await expect(relations.createTransfer(a.user, base)).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      relations.createTransfer(a.user, { ...base, income: refs(foreign)[0]! }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      relations.createTransfer(a.user, {
        ...base,
        income: { id: randomUUID(), expectedVersion: 1 },
      }),
    ).rejects.toMatchObject({ status: 404 });
    const otherIncome = await create(a, "income", 120, 1);
    await expect(
      relations.createTransfer(a.user, {
        ...base,
        income: refs(otherIncome)[0]!,
        principalKrw: 120,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      relations.createTransfer(a.user, {
        ...base,
        income: refs(otherIncome)[0]!,
        principalKrw: 100,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("blocks linked financial edits/deletion but permits memo/category/date, then permits edits after unlink", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 110),
      income = await create(a, "income", 100, 1);
    const link = await relations.createTransfer(a.user, {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 100,
    });
    for (const patch of [
      { amountKrw: 120 },
      { type: "income" as const },
      { accountId: null },
    ])
      await expect(
        transactions.update(a.user, expense.id, {
          expectedVersion: 1,
          ...patch,
        }),
      ).rejects.toMatchObject({ status: 409 });
    await expect(
      transactions.remove(a.user, expense.id, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    const category = await seedCategory(db.admin, a.user),
      edited = await transactions.update(a.user, expense.id, {
        expectedVersion: 1,
        memo: "설명",
        categoryId: category,
        occurredOn: "2026-10-02",
      });
    expect(edited.version).toBe(2);
    await expect(
      relations.unlinkTransfer(a.user, link.id, {
        expectedVersion: 1,
        transactions: refs(expense, income),
      }),
    ).rejects.toMatchObject({ status: 409 });
    await relations.unlinkTransfer(a.user, link.id, {
      expectedVersion: 1,
      transactions: refs(edited, income),
    });
    expect(
      (
        await transactions.update(a.user, expense.id, {
          expectedVersion: 2,
          amountKrw: 120,
        })
      ).amountKrw,
    ).toBe(120);
  });
  it("supports many-to-many partial refunds without duplicating income or touching other purchases", async () => {
    const a = await setup(),
      e1 = await create(a, "expense", 100),
      e2 = await create(a, "expense", 200),
      i1 = await create(a, "income", 150),
      i2 = await create(a, "income", 100),
      independent = await create(a, "expense", 50);
    const input = {
      title: "분할 구매",
      transactions: refs(e1, e2, i1, i2),
      allocations: [
        allocation(e1, i1, 70),
        allocation(e2, i1, 80),
        allocation(e2, i2, 100),
      ],
      excessCompensationConfirmed: false,
    };
    const group = await relations.createPurchase(a.user, input);
    expect(group.allocations).toHaveLength(3);
    expect((await transactions.list(a.user, {})).items).toHaveLength(5);
    await expect(
      relations.createPurchase(a.user, {
        ...input,
        transactions: refs(independent, i1),
        allocations: [allocation(independent, i1, 1)],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const other = await relations.createPurchase(a.user, {
      ...input,
      title: "독립 구매",
      transactions: refs(independent),
      allocations: [],
    });
    expect(other.transactions.map((row) => row.id)).toEqual([independent.id]);
  });
  it("requires explicit compensation approval, enforces each income cap, and preserves optional split labels", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 150);
    const input = {
      title: "보상",
      transactions: refs(expense, income),
      allocations: [allocation(expense, income, 150)],
      excessCompensationConfirmed: false,
    };
    await expect(relations.createPurchase(a.user, input)).rejects.toMatchObject(
      { status: 400 },
    );
    await expect(
      relations.createPurchase(a.user, {
        ...input,
        excessCompensationConfirmed: true,
        allocations: [allocation(expense, income, 151)],
      }),
    ).rejects.toMatchObject({ status: 400 });
    const group = await relations.createPurchase(a.user, {
      ...input,
      excessCompensationConfirmed: true,
      allocations: [
        { ...allocation(expense, income, 100), component: "refund" },
        { ...allocation(expense, income, 50), component: "compensation" },
      ],
    });
    expect(new Set(group.allocations.map((row) => row.component))).toEqual(
      new Set(["refund", "compensation"]),
    );
  });
  it("serializes competing allocation replacements and checks removed member versions", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 100);
    const base = {
      title: "구매",
      transactions: refs(expense, income),
      allocations: [allocation(expense, income, 20)],
      excessCompensationConfirmed: false,
    };
    const group = await relations.createPurchase(a.user, base);
    const updates = await Promise.allSettled(
      [30, 40].map((amount) =>
        relations.updatePurchase(a.user, group.id, {
          ...base,
          expectedVersion: 1,
          previousTransactions: refs(expense, income),
          allocations: [allocation(expense, income, amount)],
        }),
      ),
    );
    expect(
      updates.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      updates.find((result) => result.status === "rejected"),
    ).toMatchObject({ reason: { status: 409 } });
    const edited = await transactions.update(a.user, income.id, {
      expectedVersion: 1,
      memo: "새 메모",
    });
    await expect(
      relations.updatePurchase(a.user, group.id, {
        ...base,
        expectedVersion: 2,
        previousTransactions: refs(expense, income),
        transactions: refs(expense),
        allocations: [],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (
        await relations.updatePurchase(a.user, group.id, {
          ...base,
          expectedVersion: 2,
          previousTransactions: refs(expense, edited),
          transactions: refs(expense),
          allocations: [],
        })
      ).transactions,
    ).toHaveLength(1);
  });
  it("allows only one competing purchase to claim a real refund income", async () => {
    const a = await setup(),
      e1 = await create(a, "expense", 100),
      e2 = await create(a, "expense", 100),
      income = await create(a, "income", 100);
    const attempts = await Promise.allSettled(
      [e1, e2].map((expense) =>
        relations.createPurchase(a.user, {
          title: "경쟁 구매",
          transactions: refs(expense, income),
          allocations: [allocation(expense, income, 100)],
          excessCompensationConfirmed: false,
        }),
      ),
    );
    expect(attempts.filter((row) => row.status === "fulfilled")).toHaveLength(
      1,
    );
    expect(attempts.find((row) => row.status === "rejected")).toMatchObject({
      reason: { status: 409 },
    });
    expect((await relations.listPurchases(a.user)).items).toHaveLength(1);
  });
  it("prevents a transaction from participating in a transfer and a purchase", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 100, 1);
    const group = await relations.createPurchase(a.user, {
      title: "구매",
      transactions: refs(expense, income),
      allocations: [],
      excessCompensationConfirmed: false,
    });
    await expect(
      relations.createTransfer(a.user, {
        expense: refs(expense)[0]!,
        income: refs(income)[0]!,
        principalKrw: 100,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await relations.unlinkPurchase(a.user, group.id, {
      expectedVersion: 1,
      transactions: refs(expense, income),
    });
    await relations.createTransfer(a.user, {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 100,
    });
    await expect(
      relations.createPurchase(a.user, {
        title: "충돌",
        transactions: refs(expense),
        allocations: [],
        excessCompensationConfirmed: false,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("rejects stale or truncated previews, deletes only one purchase and restores original IDs/dates", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 50, 1, "2026-11-01"),
      other = await create(a, "expense", 20);
    const group = await relations.createPurchase(a.user, {
      title: "복구 구매",
      transactions: refs(expense, income),
      allocations: [allocation(expense, income, 50)],
      excessCompensationConfirmed: false,
    });
    const preview = await relations.previewTrash(a.user, income.id);
    await expect(
      relations.deleteBundle(a.user, {
        ...preview,
        transactions: [
          preview.transactions.find((row) => row.id === income.id)!,
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    await transactions.update(a.user, expense.id, {
      expectedVersion: 1,
      memo: "수정",
    });
    await expect(relations.deleteBundle(a.user, preview)).rejects.toMatchObject(
      { status: 409 },
    );
    const batch = await relations.deleteBundle(
      a.user,
      await relations.previewTrash(a.user, income.id),
    );
    expect(
      (await transactions.list(a.user, {})).items.map((row) => row.id),
    ).toEqual([other.id]);
    expect(
      (await relations.listTrash(a.user)).items.map((row) => row.id),
    ).toEqual([batch.id]);
    const restored = await relations.restoreBundle(a.user, batch.id, {
      expectedVersion: 1,
    });
    expect(restored).toMatchObject({
      id: batch.id,
      version: 2,
      restoredAt: expect.any(String),
    });
    expect(
      restored.transactions.map((row) => [row.id, row.occurredOn]),
    ).toEqual(
      expect.arrayContaining([
        [expense.id, expense.occurredOn],
        [income.id, income.occurredOn],
      ]),
    );
    expect((await relations.listPurchases(a.user)).items[0]).toMatchObject({
      id: group.id,
      version: 3,
    });
    await expect(
      relations.restoreBundle(a.user, batch.id, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await relations.listTrash(a.user)).items).toEqual([]);
    const current = await relations.getPurchase(a.user, group.id);
    await relations.unlinkPurchase(a.user, current.id, {
      expectedVersion: current.version,
      transactions: refs(...current.transactions),
    });
  });
  it("restores transfer pairs atomically and races produce only one successful restore", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 101),
      income = await create(a, "income", 100, 1);
    await relations.createTransfer(a.user, {
      expense: refs(expense)[0]!,
      income: refs(income)[0]!,
      principalKrw: 100,
    });
    const batch = await relations.deleteBundle(
      a.user,
      await relations.previewTrash(a.user, expense.id),
    );
    const result = await Promise.allSettled(
      [1, 2].map(() =>
        relations.restoreBundle(a.user, batch.id, { expectedVersion: 1 }),
      ),
    );
    expect(result.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    expect((await relations.listTransfers(a.user)).items[0]?.feeKrw).toBe(1);
    expect((await transactions.list(a.user, {})).items).toHaveLength(2);
  });
  it("ordinary single delete uses the same thirty-day trash and hides foreign batches", async () => {
    const a = await setup(),
      b = await setup(),
      expense = await create(a, "expense", 100);
    const tombstone = await transactions.remove(a.user, expense.id, {
      expectedVersion: 1,
    });
    expect(tombstone).toMatchObject({ id: expense.id, version: 2 });
    const batch = (await relations.listTrash(a.user)).items[0]!;
    expect((await relations.listTrash(b.user)).items).toEqual([]);
    await expect(
      relations.restoreBundle(b.user, batch.id, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 404 });
    await relations.restoreBundle(a.user, batch.id, { expectedVersion: 1 });
    expect((await transactions.list(a.user, {})).items[0]).toMatchObject({
      id: expense.id,
      version: 3,
    });
  });
  it("leaves every member deleted if one saved deletion version is no longer valid", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100),
      income = await create(a, "income", 100, 1);
    await relations.createPurchase(a.user, {
      title: "충돌 복구",
      transactions: refs(expense, income),
      allocations: [allocation(expense, income, 100)],
      excessCompensationConfirmed: false,
    });
    const batch = await relations.deleteBundle(
      a.user,
      await relations.previewTrash(a.user, expense.id),
    );
    // Simulate out-of-band maintenance corruption; ordinary runtime SQL cannot mutate saved versions.
    await db.admin.query(
      "alter table finance.transaction_trash_items disable trigger relation_integrity",
    );
    try {
      await db.admin.query(
        "update finance.transaction_trash_items set deleted_version=deleted_version+1 where batch_id=$1 and transaction_id=$2",
        [batch.id, income.id],
      );
    } finally {
      await db.admin.query(
        "alter table finance.transaction_trash_items enable trigger relation_integrity",
      );
    }
    await expect(
      relations.restoreBundle(a.user, batch.id, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await transactions.list(a.user, {})).items).toEqual([]);
    expect((await relations.listTrash(a.user)).items[0]?.restoredAt).toBeNull();
  });
  it("fails closed at the exact thirty-day deadline and does not partially restore a conflicted batch", async () => {
    const a = await setup(),
      expense = await create(a, "expense", 100);
    const batch = await relations.deleteBundle(
      a.user,
      await relations.previewTrash(a.user, expense.id),
    );
    // Owner-only test maintenance shifts the deadline; production grants cannot write deleted_at.
    await db.admin.query(
      "alter table finance.transaction_trash_batches disable trigger trash_batch_version",
    );
    await db.admin.query(
      "alter table finance.transaction_trash_batches disable trigger relation_integrity",
    );
    try {
      await db.admin.query(
        "update finance.transaction_trash_batches set deleted_at=clock_timestamp()-interval '30 days' where id=$1",
        [batch.id],
      );
    } finally {
      await db.admin.query(
        "alter table finance.transaction_trash_batches enable trigger trash_batch_version",
      );
      await db.admin.query(
        "alter table finance.transaction_trash_batches enable trigger relation_integrity",
      );
    }
    await expect(
      relations.restoreBundle(a.user, batch.id, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await relations.listTrash(a.user)).items).toEqual([]);
    expect((await transactions.list(a.user, {})).items).toEqual([]);
  });
});
