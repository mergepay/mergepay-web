import { describe, it, expect } from "vitest";
import { formatAmount, formatCurrencyAmount, formatMoney } from "../format";
import {
  STROOPS_PER_UNIT,
  calculateSplit,
  computeSharesAmounts,
  evenSplitValues,
  fromStroops,
  toStroops,
} from "../split";

describe("Currency Formatting & Split Calculation Utilities (#1005)", () => {
  describe("uneven split remainder handling", () => {
    it("splits $10 evenly across 3 participants with exact stroop sum", () => {
      const totalStroops = toStroops("10");
      const shares = computeSharesAmounts(totalStroops, [1, 1, 1]);

      expect(shares.reduce((acc, s) => acc + s, 0n)).toBe(totalStroops);
      expect(shares.map(fromStroops)).toEqual([
        "3.3333334",
        "3.3333333",
        "3.3333333",
      ]);
    });

    it("computes equal split via calculateSplit for $10 across 3 people", () => {
      const result = calculateSplit("equal", "10", [
        { userId: "alice" },
        { userId: "bob" },
        { userId: "carol" },
      ]);

      expect(result.balance).toBe("balanced");
      expect(result.remainingStroops).toBe(0n);
      expect(result.rows).toHaveLength(3);
      expect(result.allocatedStroops).toBe(toStroops("10"));
    });

    it("distributes 1 stroop (0.0000001) across 3 participants deterministically", () => {
      const shares = computeSharesAmounts(1n, [1, 1, 1]);
      expect(shares).toEqual([1n, 0n, 0n]);
      expect(evenSplitValues("custom", "0.0000001", ["a", "b", "c"])).toEqual([
        { userId: "a", amount: "0.0000001" },
        { userId: "b", amount: "0" },
        { userId: "c", amount: "0" },
      ]);
    });
  });

  describe("zero amounts and large integers", () => {
    it("handles zero totals without throwing or producing negative zero", () => {
      expect(computeSharesAmounts(0n, [1, 2, 3])).toEqual([0n, 0n, 0n]);
      expect(formatCurrencyAmount("0", "USDC")).toBe("0.00 USDC");
      expect(formatCurrencyAmount("-0", "XLM")).toBe("0.00 XLM");
      expect(formatAmount("0")).toBe("0.00");
    });

    it("handles large integer totals without precision loss", () => {
      const oneBillionXlm = 1_000_000_000n * STROOPS_PER_UNIT;
      const shares = computeSharesAmounts(oneBillionXlm, [1, 1, 1, 1, 1, 1, 1]);
      expect(shares.reduce((acc, s) => acc + s, 0n)).toBe(oneBillionXlm);

      expect(formatMoney("1000000000", "XLM")).toBe("1,000,000,000.00 XLM");
      expect(formatCurrencyAmount("987654321.1234567", "USDC")).toBe(
        "987,654,321.1234567 USDC"
      );
    });
  });

  describe("currency formatting edge cases", () => {
    it("preserves stroop precision and handles invalid inputs safely", () => {
      expect(formatCurrencyAmount("0.0000001", "XLM")).toBe("0.0000001 XLM");
      expect(formatCurrencyAmount("12.5", " usdc ")).toBe("12.50 USDC");
      expect(formatCurrencyAmount(null, "XLM")).toBe("— XLM");
      expect(formatCurrencyAmount("not-a-number", "USDC")).toBe("— USDC");
    });
  });
});

