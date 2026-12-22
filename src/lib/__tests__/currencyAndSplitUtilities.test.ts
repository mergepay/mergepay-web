/**
 * Issue #1037 — unit tests for currency formatting and split calculation
 * utilities.
 *
 * Runs under the project's `tsx --test src/lib/__tests__/*.test.ts` runner,
 * using node:test like the other suites in this folder. Covers zero amounts,
 * uneven splits, large values, 7-decimal Stellar precision, asset identifier
 * formatting and deterministic remainder allocation.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatAmount,
  formatCurrencyAmount,
  formatMoney,
  shortHash,
  shortKey,
} from "../format";
import {
  allocateEqualRemainder,
  calculateSplit,
  computeSharesAmounts,
  evenSplitValues,
  formatBasisPoints,
  fromStroops,
  splitByCustom,
  splitByPercentage,
  splitEqual,
  toStroops,
} from "../split";
import {
  normalizeAmount,
  parseAmount,
  toStroops as moneyToStroops,
  fromStroops as moneyFromStroops,
  exceedsBalance,
} from "../money";

/** Sum split outputs in stroops so exact totals can be asserted. */
function sumStroops(shares: Array<{ amount: string }>): bigint {
  return shares.reduce((sum, share) => sum + toStroops(share.amount), BigInt(0));
}

describe("currency formatting edge cases (#1037)", () => {
  it("formats zero amounts without fabricating a value", () => {
    assert.equal(formatCurrencyAmount("0", "XLM"), "0.00 XLM");
    assert.equal(formatCurrencyAmount("0.0000000", "USDC"), "0.00 USDC");
    assert.equal(formatCurrencyAmount("-0", "XLM"), "0.00 XLM");
    assert.equal(formatAmount("0"), "0.00");
    assert.equal(formatMoney("0", "XLM"), "0.00 XLM");
  });

  it("keeps Stellar 7-decimal precision for XLM and USDC", () => {
    assert.equal(formatCurrencyAmount("0.0000001", "XLM"), "0.0000001 XLM");
    assert.equal(formatCurrencyAmount("0.0000001", "USDC"), "0.0000001 USDC");
    assert.equal(formatCurrencyAmount("1.5000000", "XLM"), "1.50 XLM");
    assert.equal(formatCurrencyAmount("1.00000005", "XLM"), "1.0000001 XLM");
    assert.equal(formatCurrencyAmount("1.00000004", "XLM"), "1.00 XLM");
    assert.equal(formatCurrencyAmount("-0.0000001", "USDC"), "-0.0000001 USDC");
  });

  it("groups large values and handles custom options deterministically", () => {
    assert.equal(
      formatCurrencyAmount("1000000000000.50", "XLM"),
      "1,000,000,000,000.50 XLM"
    );
    assert.equal(
      formatCurrencyAmount("1234567.8901234", "USDC"),
      "1,234,567.8901234 USDC"
    );
    assert.equal(
      formatCurrencyAmount("1234.5", "USDC", { locale: "de-DE" }),
      "1.234,50 USDC"
    );
    assert.equal(
      formatCurrencyAmount("25.5", "XLM", { signDisplay: "always" }),
      "+25.50 XLM"
    );
  });

  it("normalises asset identifiers and never invents a code", () => {
    assert.equal(formatCurrencyAmount("100", " usdc "), "100.00 USDC");
    assert.equal(formatCurrencyAmount("100", "xlm"), "100.00 XLM");
    assert.equal(formatCurrencyAmount(null, "XLM"), "— XLM");
    assert.equal(formatCurrencyAmount("not-a-number", "USDC"), "— USDC");
    assert.equal(formatCurrencyAmount("10", null), "10.00");
    assert.equal(formatMoney("42", "USDC"), "42.00 USDC");
  });

  it("shortens hashes and public keys predictably", () => {
    const key = "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUV";
    assert.equal(shortKey(key), `${key.slice(0, 4)}…${key.slice(-4)}`);
    assert.equal(shortHash("a".repeat(64)), "aaaaaa…aaaaaa");
  });
});

describe("money parsing and balance guards (#1037)", () => {
  it("normalises valid amounts to plain decimals and rejects invalid ones", () => {
    assert.equal(normalizeAmount("1.5"), "1.5");
    assert.equal(normalizeAmount("42.1234567"), "42.1234567");
    assert.equal(normalizeAmount("0.0000001"), "0.0000001");
    assert.throws(() => normalizeAmount("0"));
    assert.throws(() => normalizeAmount("abc"));
    assert.throws(() => normalizeAmount("1.12345678"));
  });

  it("rejects malformed amounts and more than seven decimals", () => {
    assert.equal(parseAmount("abc"), null);
    assert.equal(parseAmount("1.12345678"), null);
    assert.equal(parseAmount(""), null);
    assert.equal(parseAmount("0.0000001"), "0.0000001");
  });

  it("converts between stroops and decimal strings without drift", () => {
    assert.equal(moneyToStroops("0.0000001"), BigInt(1));
    assert.equal(moneyToStroops("1.0000000"), BigInt(10_000_000));
    assert.equal(moneyFromStroops(BigInt(12_345_678)), "1.2345678");
    assert.equal(fromStroops(toStroops("999999999999.9999999")), "999999999999.9999999");
  });

  it("compares large balances against a requested spend", () => {
    assert.equal(exceedsBalance("1.0000000", "90000000000.0000000"), false);
    assert.equal(exceedsBalance("1.0000001", "1.0000000"), true);
    assert.equal(exceedsBalance("0.0000001", "0"), true);
    assert.equal(exceedsBalance("not-a-number", "10"), true);
  });
});

describe("split calculation utilities (#1037)", () => {
  it("splits unevenly and allocates every stroop deterministically", () => {
    // 10 XLM across three people: 3.3333334 / 3.3333333 / 3.3333333.
    const shares = splitEqual("10.00", ["a", "b", "c"]);
    assert.deepEqual(
      shares.map((s) => s.amount),
      ["3.3333334", "3.3333333", "3.3333333"]
    );
    assert.equal(sumStroops(shares), toStroops("10.00"));
  });

  it("returns an empty list for an empty participant list", () => {
    assert.deepEqual(splitEqual("10.00", []), []);
  });

  it("handles zero totals for every split mode", () => {
    assert.deepEqual(
      splitEqual("0", ["a", "b"]).map((s) => s.amount),
      ["0.0000000", "0.0000000"]
    );
    assert.deepEqual(
      splitByPercentage("0", [
        { userId: "a", percent: 30 },
        { userId: "b", percent: 70 },
      ]).map((s) => s.amount),
      ["0.0000000", "0.0000000"]
    );
    assert.deepEqual(computeSharesAmounts(BigInt(0), [1, 2, 3]), [
      BigInt(0),
      BigInt(0),
      BigInt(0),
    ]);
  });

  it("allocates large values without losing precision", () => {
    const total = "92233720368547.7580707"; // near Stellar's int64 stroop max
    const shares = splitEqual(total, ["a", "b", "c"]);
    assert.equal(sumStroops(shares), toStroops(total));
    assert.equal(computeSharesAmounts(BigInt(1), [1, 1]).length, 2);
  });

  it("handles percentage splits including rounding remainders", () => {
    const shares = splitByPercentage("100.00", [
      { userId: "a", percent: 33.33 },
      { userId: "b", percent: 33.33 },
      { userId: "c", percent: 33.34 },
    ]);
    assert.equal(sumStroops(shares), toStroops("100.00"));
    assert.deepEqual(
      shares.map((s) => s.amount),
      ["33.3300000", "33.3300000", "33.3400000"]
    );
  });

  it("normalises custom shares to the 7-decimal contract", () => {
    const shares = splitByCustom("40", [
      { userId: "a", amount: "10" },
      { userId: "b", amount: "30.5" },
    ]);
    assert.deepEqual(
      shares.map((s) => s.amount),
      ["10.0000000", "30.5000000"]
    );
  });

  it("round-robins leftover stroops across participants", () => {
    assert.deepEqual(allocateEqualRemainder(BigInt(10), 3), [
      BigInt(4),
      BigInt(3),
      BigInt(3),
    ]);
  });

  it("keeps per-row shares within one stroop of the exact quotient", () => {
    const result = calculateSplit("equal", "100.00", [
      { userId: "a" },
      { userId: "b" },
      { userId: "c" },
    ]);
    assert.equal(result.balance, "balanced");
    assert.equal(result.remainingStroops, BigInt(0));
    const expected = toStroops("100.00") / BigInt(3);
    for (const row of result.rows) {
      const diff = row.stroops! - expected;
      assert.ok(diff >= BigInt(0) && diff <= BigInt(1));
    }
  });

  it("flags invalid totals, invalid percentages and unbalanced custom splits", () => {
    assert.equal(calculateSplit("equal", "0", [{ userId: "a" }]).balance, "invalid");
    assert.equal(calculateSplit("custom", "10", [{ userId: "a", amount: "4" }]).balance, "under");
    assert.equal(
      calculateSplit("percentage", "10", [
        { userId: "a", percent: "60" },
        { userId: "b", percent: "60" },
      ]).balance,
      "over"
    );
    const invalid = calculateSplit("custom", "10", [{ userId: "a", amount: "oops" }]);
    assert.equal(invalid.balance, "invalid");
    assert.deepEqual(invalid.invalidRows, [0]);
  });

  it("generates balanced starting values for each mode", () => {
    const equal = evenSplitValues("equal", "10", ["a", "b", "c"]);
    assert.equal(equal.length, 3);
    const percents = evenSplitValues("percentage", "10", ["a", "b", "c"]);
    assert.equal(
      percents.reduce((sum, row) => sum + Number(row.percent), 0).toFixed(2),
      "100.00"
    );
    assert.equal(formatBasisPoints(3334), "33.34");
  });
});
