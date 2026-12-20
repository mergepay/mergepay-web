import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeSharesAmounts,
  calculateSplit,
  evenSplitValues,
  splitEqual,
  splitByCustom,
  splitByPercentage,
  toStroops,
  fromStroops,
  STROOPS_PER_UNIT,
} from "../split";

describe("Comprehensive Expense Split Calculation Utilities Suite", () => {
  it("handles fiat/crypto rounding precision correctly for Stellar 7-decimal amounts", () => {
    // 1 XLM = 10000000 stroops. Test high-precision crypto values.
    const amountStr = "123.4567891";
    const stroops = toStroops(amountStr);
    assert.equal(stroops, 1234567891n);
    assert.equal(fromStroops(stroops), "123.4567891");

    // Test rounding behavior half-away-from-zero past 7 decimals
    const highPrecision = toStroops("0.1234567889");
    assert.equal(highPrecision, 1234568n);
  });

  it("handles unequal splits and uneven remainders across participants", () => {
    // 100 stroops split 3 ways: remainder distributed deterministically
    const shares = computeSharesAmounts(100n, [1, 1, 1]);
    assert.deepEqual(shares, [34n, 33n, 33n]);
    const total = shares.reduce((acc, val) => acc + val, 0n);
    assert.equal(total, 100n);
  });

  it("handles zero-value inputs and zero-weight participants gracefully", () => {
    const zeroShares = computeSharesAmounts(0n, [1, 1, 1]);
    assert.deepEqual(zeroShares, [0n, 0n, 0n]);

    const zeroWeight = computeSharesAmounts(100n, [0, 1, 0]);
    assert.deepEqual(zeroWeight, [0n, 100n, 0n]);
  });

  it("handles large group expense distributions correctly", () => {
    const count = 50;
    const total = 1_000_000_000n; // 100 XLM in stroops
    const weights = new Array(count).fill(1);
    const shares = computeSharesAmounts(total, weights);

    assert.equal(shares.length, count);
    const sum = shares.reduce((acc, val) => acc + val, 0n);
    assert.equal(sum, total);

    // Spread between max and min share should be at most 1 stroop
    const minShare = shares.reduce((m, v) => (v < m ? v : m), shares[0]);
    const maxShare = shares.reduce((m, v) => (v > m ? v : m), shares[0]);
    assert.ok(maxShare - minShare <= 1n);
  });
});
