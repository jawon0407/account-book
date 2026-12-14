import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asCoreRole,
  openCoreDatabase,
  type CoreDatabase,
} from "./support/core-database.js";
import { seedAccount, seedUser } from "./support/core-fixtures.js";

describe("relationship database defense in depth", () => {
  let db: CoreDatabase;
  beforeAll(async () => {
    db = await openCoreDatabase();
  });
  afterAll(async () => {
    await db?.close();
  });
  /** @returns Isolated real owner/account/transaction fixtures. */
  async function setup() {
    const user = await seedUser(db.admin),
      a = await seedAccount(db.admin, user),
      b = await seedAccount(db.admin, user);
    const expense = (
      await db.admin.query(
        "insert into finance.transaction_history(user_id,account_id,kind,amount_krw,occurred_on) values($1,$2,'expense',100,'2026-10-01') returning id",
        [user, a],
      )
    ).rows[0].id as string;
    const income = (
      await db.admin.query(
        "insert into finance.transaction_history(user_id,account_id,kind,amount_krw,occurred_on) values($1,$2,'income',150,'2026-11-01') returning id",
        [user, b],
      )
    ).rows[0].id as string;
    return { user, a, b, expense, income };
  }
  /** @param a Fixture. @param amount Allocation amount. @param approved Explicit compensation approval. @param wrongKind Whether endpoints are intentionally reversed. */
  async function purchase(
    a: Awaited<ReturnType<typeof setup>>,
    amount: number,
    approved: boolean,
    wrongKind = false,
  ) {
    const group = (
      await db.admin.query(
        "insert into finance.purchase_groups(user_id,title,excess_compensation_confirmed) values($1,'합성 구매',$2) returning id",
        [a.user, approved],
      )
    ).rows[0].id;
    await db.admin.query(
      "insert into finance.purchase_group_members(user_id,purchase_group_id,transaction_id) values($1,$2,$3),($1,$2,$4)",
      [a.user, group, a.expense, a.income],
    );
    await db.admin.query(
      "insert into finance.refund_allocations(user_id,purchase_group_id,expense_transaction_id,income_transaction_id,amount_krw) values($1,$2,$3,$4,$5)",
      [
        a.user,
        group,
        wrongKind ? a.income : a.expense,
        wrongKind ? a.expense : a.income,
        amount,
      ],
    );
    await db.admin.query("set constraints all immediate");
    return group;
  }
  const tables = [
    "transfer_links",
    "purchase_groups",
    "purchase_group_members",
    "refund_allocations",
    "transaction_trash_batches",
    "transaction_trash_items",
  ];
  it("forces RLS and denies all unrelated runtime roles", async () => {
    const a = await setup();
    expect(
      (
        await db.admin.query(
          "select c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='finance' and c.relname=any($1::text[])",
          [tables],
        )
      ).rows,
    ).toEqual(
      tables.map(() => ({ relrowsecurity: true, relforcerowsecurity: true })),
    );
    for (const role of [
      "anon",
      "authenticated",
      "service_role",
      "app_session_bff",
    ] as const)
      for (const table of tables)
        await expect(
          asCoreRole(db.admin, role, a.user, () =>
            db.admin.query(`select * from finance.${table}`),
          ),
        ).rejects.toMatchObject({ code: "42501" });
    for (const table of tables)
      await asCoreRole(db.admin, "app_api", undefined, async () => {
        expect(
          (await db.admin.query(`select * from finance.${table}`)).rows,
        ).toEqual([]);
      });
  });
  it("rejects spoofed owners and foreign composite transaction references", async () => {
    const a = await setup(),
      b = await setup();
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () =>
        db.admin.query(
          "insert into finance.transfer_links(user_id,expense_transaction_id,income_transaction_id,principal_krw) values($1,$2,$3,100)",
          [b.user, b.expense, b.income],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () =>
        db.admin.query(
          "insert into finance.transfer_links(user_id,expense_transaction_id,income_transaction_id,principal_krw) values($1,$2,$3,100)",
          [a.user, a.expense, b.income],
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () =>
        db.admin.query("update finance.transfer_links set version=9"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () =>
        db.admin.query(
          "update finance.transaction_trash_batches set deleted_at=clock_timestamp()",
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () =>
        db.admin.query("delete from finance.transaction_trash_items"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
  it("enforces scalar, transfer amount/direction and distinct-account rules in SQL", async () => {
    const a = await setup();
    for (const amount of [0, -1, "9007199254740992"])
      await expect(
        asCoreRole(db.admin, "app_api", a.user, () =>
          db.admin.query(
            "insert into finance.transfer_links(user_id,expense_transaction_id,income_transaction_id,principal_krw) values($1,$2,$3,$4)",
            [a.user, a.expense, a.income, amount],
          ),
        ),
      ).rejects.toMatchObject({ code: "23514" });
    for (const [expense, income, principal] of [
      [a.expense, a.income, 100],
      [a.income, a.expense, 100],
      [a.expense, a.income, 150],
    ]) {
      await expect(
        asCoreRole(db.admin, "app_api", a.user, async () => {
          await db.admin.query(
            "insert into finance.transfer_links(user_id,expense_transaction_id,income_transaction_id,principal_krw) values($1,$2,$3,$4)",
            [a.user, expense, income, principal],
          );
          await db.admin.query("set constraints all immediate");
        }),
      ).rejects.toMatchObject({ code: "23514" });
    }
  });
  it("enforces income cap, explicit compensation, and allocation direction at commit", async () => {
    const a = await setup();
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () => purchase(a, 151, true)),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () => purchase(a, 150, false)),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, () => purchase(a, 1, true, true)),
    ).rejects.toMatchObject({ code: "23514" });
    await asCoreRole(db.admin, "app_api", a.user, async () => {
      const id = await purchase(a, 150, true);
      expect(id).toMatch(/^[a-f0-9-]{36}$/u);
    });
  });
  it("does not allow allocations or memberships across another purchase or owner", async () => {
    const a = await setup(),
      b = await setup();
    await expect(
      asCoreRole(db.admin, "app_api", a.user, async () => {
        const group = (
          await db.admin.query(
            "insert into finance.purchase_groups(user_id,title) values($1,'구매') returning id",
            [a.user],
          )
        ).rows[0].id;
        await db.admin.query(
          "insert into finance.purchase_group_members(user_id,purchase_group_id,transaction_id) values($1,$2,$3)",
          [a.user, group, b.expense],
        );
      }),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, async () => {
        const id = await purchase(a, 50, false);
        await db.admin.query(
          "insert into finance.refund_allocations(user_id,purchase_group_id,expense_transaction_id,income_transaction_id,amount_krw) values($1,$2,$3,$4,1)",
          [a.user, id, a.expense, randomUUID()],
        );
      }),
    ).rejects.toMatchObject({ code: "23503" });
  });
  it("blocks linked financial edits and isolated deletion even from direct runtime SQL", async () => {
    const a = await setup();
    await db.admin.query("begin");
    try {
      await purchase(a, 50, false);
      await db.admin.query("commit");
    } catch (error) {
      await db.admin.query("rollback");
      throw error;
    }
    for (const field of ["amount_krw=99", "kind='income'", "account_id=null"])
      await expect(
        asCoreRole(db.admin, "app_api", a.user, () =>
          db.admin.query(
            `update finance.transaction_history set ${field} where id=$1`,
            [a.expense],
          ),
        ),
      ).rejects.toMatchObject({ code: "23514" });
    await expect(
      asCoreRole(db.admin, "app_api", a.user, async () => {
        await db.admin.query(
          "update finance.transaction_history set deleted_at=clock_timestamp() where id=$1",
          [a.expense],
        );
        await db.admin.query("set constraints all immediate");
      }),
    ).rejects.toMatchObject({ code: "23514" });
    await asCoreRole(db.admin, "app_api", a.user, async () => {
      expect(
        (
          await db.admin.query(
            "update finance.transaction_history set memo='설명' where id=$1 returning version",
            [a.expense],
          )
        ).rows[0].version,
      ).toBe("2");
      await db.admin.query("set constraints all immediate");
    });
  });
});
