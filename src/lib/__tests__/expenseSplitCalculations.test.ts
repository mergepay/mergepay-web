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
    const amountStr = "123.4567891";
    const stroops = toStroops(amountStr);
    assert.equal(stroops, 1234567891n);
    assert.equal(fromStroops(stroops), "123.4567891");

    const highPrecision = toStroops("0.1234567889");
    assert.equal(highPrecision, 1234567n); // truncated at the stroop boundary
  });

  it("handles unequal splits and uneven remainders across participants", () => {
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
    const total = 1_000_000_000n;
    const weights = new Array(count).fill(1);
    const shares = computeSharesAmounts(total, weights);

    assert.equal(shares.length, count);
    const sum = shares.reduce((acc, val) => acc + val, 0n);
    assert.equal(sum, total);

    const minShare = shares.reduce((m, v) => (v < m ? v : m), shares[0]);
    const maxShare = shares.reduce((m, v) => (v > m ? v : m), shares[0]);
    assert.ok(maxShare - minShare <= 1n);
  });
});
