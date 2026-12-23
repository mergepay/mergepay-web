/**
 * Comprehensive unit tests for currency calculation and split rounding logic.
 * 
 * Covers even splits, percentage splits, uneven cent distributions, prime number
 * of participants, and verifies that the sum of split shares always equals the total amount.
 */
import { describe, expect, it } from "vitest";
import {
  computeSharesAmounts,
  calculateSplit,
  splitEqual,
  splitByPercentage,
  splitByCustom,
  toStroops,
  fromStroops,
  ALLOCATION_TOLERANCE,
} from "../split";
import {
  parseExactDecimal,
  normalizeAmount,
  parseAmount,
  toStroops as moneyToStroops,
  fromStroops as moneyFromStroops,
} from "../money";

const sum = (values: bigint[]) => values.reduce((acc, v) => acc + v, 0n);

describe("Currency Calculation and Split Rounding Suite", () => {
  it("ensures equal split shares sum exactly to total for prime number of participants", () => {
    // Prime counts: 3, 5, 7, 11 participants
    const primeCounts = [3, 5, 7, 11];
    const testAmounts = [
      "100.00",
      "10.00",
      "1.00",
      "0.33",
      "1234.5678901",
    ];

    for (const count of primeCounts) {
      for (const amt of testAmounts) {
        const totalStroops = toStroops(amt);
        const weights = new Array(count).fill(1);
        const shares = computeSharesAmounts(totalStroops, weights);

        expect(shares.length).toBe(count);
        const totalShares = sum(shares);
        expect(totalShares).toBe(totalStroops);

        // Difference between max and min share should be at most 1 stroop (remainder distribution)
        const maxShare = shares.reduce((m, v) => (v > m ? v : m), shares[0]);
        const minShare = shares.reduce((m, v) => (v < m ? v : m), shares[0]);
        expect(maxShare - minShare).toBeLessThanOrEqual(1n);
      }
    }
  });

  it("handles percentage splits and rounding drift correctly", () => {
    const totalAmount = "100.00";
    // 33.33%, 33.33%, 33.34%
    const percentages = [33.33, 33.33, 33.34];
    const totalStroops = toStroops(totalAmount);

    const shares = computeSharesAmounts(
      totalStroops,
      percentages.map((p) => p / 100)
    );

    expect(shares.length).toBe(3);
    expect(sum(shares)).toBe(totalStroops);
  });

  it("handles uneven cent distributions with extreme precision constraints", () => {
    // 1 cent (100,000 stroops or 1 stroop) split among 3 participants
    const totalStroops = 1n;
    const shares = computeSharesAmounts(totalStroops, [1, 1, 1]);

    expect(shares).toEqual([1n, 0n, 0n]);
    expect(sum(shares)).toBe(totalStroops);
  });

  it("validates custom split amounts sum verification", () => {
    const totalStroops = toStroops("50.00");
    const customAmounts = [20.00, 15.00, 15.00].map(String);
    const shares = customAmounts.map((a) => toStroops(a));

    expect(sum(shares)).toBe(totalStroops);
  });

  it("handles zero amounts and zero-weight participants gracefully", () => {
    const totalStroops = toStroops("0.00");
    const shares = computeSharesAmounts(totalStroops, [1, 1, 1]);
    expect(shares).toEqual([0n, 0n, 0n]);

    const nonZeroTotal = toStroops("75.50");
    const mixedShares = computeSharesAmounts(nonZeroTotal, [1, 0, 1]);
    expect(sum(mixedShares)).toBe(nonZeroTotal);
    expect(mixedShares[1]).toBe(0n);
  });
});
