/** Builds a schema-maximum synthetic request without real financial or authentication data. */
export function maximumPurchaseBody(update = false) {
  const transactions = Array.from({ length: 100 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    expectedVersion: Number.MAX_SAFE_INTEGER,
  }));
  return {
    // JSON escaping is longer than UTF-8 for these permitted title characters.
    title: String.fromCharCode(0).repeat(100),
    transactions,
    allocations: Array.from({ length: 500 }, (_, index) => ({
      expenseTransactionId: transactions[index % 50]!.id,
      incomeTransactionId: transactions[50 + Math.floor(index / 50)]!.id,
      amountKrw: Number.MAX_SAFE_INTEGER,
      component: "compensation" as const,
    })),
    excessCompensationConfirmed: false,
    ...(update
      ? {
          expectedVersion: Number.MAX_SAFE_INTEGER,
          previousTransactions: transactions,
        }
      : {}),
  };
}

/** Adds legal JSON whitespace to hit a byte boundary exactly. */
export function paddedJson(value: unknown, bytes: number): string {
  const json = JSON.stringify(value);
  const length = Buffer.byteLength(json, "utf8");
  if (length > bytes) throw new Error("TEST_BODY_TOO_LARGE");
  return json + " ".repeat(bytes - length);
}
