import { expect, it } from "vitest";
import { targetFor } from "./operations.js";
import { financialOperations } from "./financial-operations.js";
const id = "11111111-1111-4111-8111-111111111111";
it.each(["transfersList", "purchasesList", "trashList"] as const)(
  "validates bounded, unique list query for %s",
  (name) => {
    const operation = financialOperations[name],
      path = operation.path.replace("/v1/", "/api/");
    expect(
      targetFor(
        operation,
        new URL(`https://app.test${path}?limit=50&cursor=${id}`),
        {},
      ),
    ).toBe(`${operation.path}?cursor=${id}&limit=50`);
    for (const query of [
      "limit=51",
      "limit=1&limit=2",
      "cursor=bad",
      "userId=" + id,
      "limit=Infinity",
      "limit=",
      "limit=1.5",
    ])
      expect(() =>
        targetFor(operation, new URL(`https://app.test${path}?${query}`), {}),
      ).toThrow();
  },
);
it("allows transaction filtering only for active relation lists, never trash or details", () => {
  for (const name of ["transfersList", "purchasesList"] as const) {
    const operation = financialOperations[name];
    expect(
      targetFor(
        operation,
        new URL(
          `https://app.test${operation.path.replace("/v1/", "/api/")}?transactionId=${id}`,
        ),
        {},
      ),
    ).toContain(`transactionId=${id}`);
  }
  expect(() =>
    targetFor(
      financialOperations.trashList,
      new URL(`https://app.test/api/transaction-trash?transactionId=${id}`),
      {},
    ),
  ).toThrow();
  expect(() =>
    targetFor(
      financialOperations.trashGet,
      new URL(`https://app.test/api/transaction-trash/${id}?limit=1`),
      { id },
    ),
  ).toThrow();
  expect(
    targetFor(
      financialOperations.trashGet,
      new URL(`https://app.test/api/native/transaction-trash/${id}`),
      { id },
      "/api/native/",
    ),
  ).toBe(`/v1/transaction-trash/${id}`);
});
