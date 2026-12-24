/**
 * Issues #1033 and #1026 — pin the `MP:<code>` memo helpers used when a
 * settlement transaction is built, and the expense-form edge cases the
 * issue names (zero/negative amounts, percentage remainders).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatSettlementMemo, isSettlementMemo } from "../stellar/transactions";
import { STELLAR_MEMO_MAX_BYTES } from "../memoValidation";
import { expenseFormSchema } from "../validations/expense";

describe("settlement memo formatting (#1033)", () => {
  it("adds the MP: prefix to a bare code and keeps a full memo", () => {
    assert.equal(formatSettlementMemo("dinner-1a2b"), "MP:dinner-1a2b");
    assert.equal(formatSettlementMemo("  MP:dinner-1a2b "), "MP:dinner-1a2b");
  });

  it("treats the prefix case-insensitively without doubling it", () => {
    assert.equal(formatSettlementMemo("mp:abc"), "MP:abc");
  });

  for (const bad of ["", "MP:", "has space", "MP:emoji🙂", "MP:" + "a".repeat(STELLAR_MEMO_MAX_BYTES)]) {
    it(`refuses ${JSON.stringify(bad)} before a transaction is built`, () => {
      assert.throws(() => formatSettlementMemo(bad));
    });
  }

  it("accepts a memo that exactly fills the 28-byte text memo", () => {
    const memo = "MP:" + "a".repeat(STELLAR_MEMO_MAX_BYTES - 3);
    assert.equal(isSettlementMemo(memo), true);
    assert.equal(isSettlementMemo(memo + "a"), false);
  });
});

describe("expense form edge cases (#1026)", () => {
  const base = {
    title: "Rent",
    description: "Monthly rent",
    amount: "100",
    assetCode: "XLM",
    assetIssuer: null,
    splitType: "equal" as const,
    shares: [{ userId: "a" }, { userId: "b" }, { userId: "c" }],
    payerUserId: "a",
    memo: null,
    receiptUrl: null,
  };

  it("rejects zero and negative totals", () => {
    for (const amount of ["0", "-1", "-0.5"]) {
      assert.equal(expenseFormSchema.safeParse({ ...base, amount }).success, false, amount);
    }
  });

  it("rejects a missing title", () => {
    assert.equal(expenseFormSchema.safeParse({ ...base, title: "  " }).success, false);
  });

  it("accepts thirds that leave a remainder when the percentages total 100", () => {
    const shares = [
      { userId: "a", percent: 33.34 },
      { userId: "b", percent: 33.33 },
      { userId: "c", percent: 33.33 },
    ];
    assert.equal(expenseFormSchema.safeParse({ ...base, splitType: "percentage", shares }).success, true);
  });

  it("rejects a negative custom share even when the shares sum to the total", () => {
    const shares = [
      { userId: "a", amount: "110" },
      { userId: "b", amount: "0" },
      { userId: "c", amount: "-10" },
    ];
    const r = expenseFormSchema.safeParse({ ...base, splitType: "custom", shares });
    assert.equal(r.success, false);
  });
});
