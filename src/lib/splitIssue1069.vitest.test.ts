import { describe, it, expect } from "vitest";
import {
  splitEqual,
  splitByPercentage,
  splitByCustom,
  computeSharesAmounts,
  toStroops,
  fromStroops,
  STROOPS_PER_UNIT,
  allocateEqualRemainder,
  calculateSplit,
  evenSplitValues,
  trimAmount,
} from "./split";

describe("splitEqual", () => {
  it("splits an amount evenly across three participants with an exact sum", () => {
    const result = splitEqual("10.00", ["user-1", "user-2", "user-3"]);
    expect(result).toHaveLength(3);
    expect(result[0].amount).toBe("3.3333334");
    expect(result[1].amount).toBe("3.3333333");
    expect(result[2].amount).toBe("3.3333333");
  });

  it("splits an amount evenly across two participants", () => {
    const result = splitEqual("10.00", ["user-1", "user-2"]);
    expect(result).toHaveLength(2);
    expect(result[0].amount).toBe("5.0000000");
    expect(result[1].amount).toBe("5.0000000");
  });

  it("splits an amount evenly across five participants", () => {
    const result = splitEqual("10.00", ["u1", "u2", "u3", "u4", "u5"]);
    expect(result).toHaveLength(5);
    expect(sumStroops(result)).toBe(toStroops("10.00"));
  });
});

describe("splitByPercentage", () => {
  it("splits $10 across 3 with 33.33/33.33/33.34", () => {
    const result = splitByPercentage("10.00", [
      { userId: "u1", percent: 33.33 },
      { userId: "u2", percent: 33.33 },
      { userId: "u3", percent: 33.34 },
    ]);
    expect(result).toHaveLength(3);
    const totalStroops = result.reduce(
      (sum, r) => sum + toStroops(r.amount),
      BigInt(0)
    );
    expect(totalStroops).toBe(toStroops("10.00"));
  });

  it("splits $100 across 4 with equal percentages", () => {
    const result = splitByPercentage("100.00", [
      { userId: "u1", percent: 25 },
      { userId: "u2", percent: 25 },
      { userId: "u3", percent: 25 },
      { userId: "u4", percent: 25 },
    ]);
    expect(result).toHaveLength(4);
    const totalStroops = result.reduce(
      (sum, r) => sum + toStroops(r.amount),
      BigInt(0)
    );
    expect(totalStroops).toBe(toStroops("100.00"));
  });

  it("handles a single recipient with 100%", () => {
    const result = splitByPercentage("50.00", [{ userId: "u1", percent: 100 }]);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe("50.0000000");
  });
});

describe("splitByCustom", () => {
  it("splits $10.50 with custom amounts", () => {
    const result = splitByCustom("10.50", [
      { userId: "u1", amount: "3.00" },
      { userId: "u2", amount: "7.50" },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].amount).toBe("3.0000000");
    expect(result[1].amount).toBe("7.5000000");
  });

  it("splits $100 with multiple custom shares", () => {
    const result = splitByCustom("100.00", [
      { userId: "u1", amount: "20.00" },
      { userId: "u2", amount: "30.00" },
      { userId: "u3", amount: "50.00" },
    ]);
    expect(result).toHaveLength(3);
    const totalStroops = result.reduce(
      (sum, r) => sum + toStroops(r.amount),
      BigInt(0)
    );
    expect(totalStroops).toBe(toStroops("100.00"));
  });
});

describe("computeSharesAmounts", () => {
  it("equal split of 100 stroops across 3 members → [34, 33, 33] summing to 100", () => {
    const result = computeSharesAmounts(100n, [1, 1, 1]);
    expect(result).toEqual([34n, 33n, 33n]);
  });

  it("equal split of 1 stroop across 2 members → [1, 0]", () => {
    const result = computeSharesAmounts(1n, [1, 1]);
    expect(result).toEqual([1n, 0n]);
  });

  it("zero total returns zeros", () => {
    const result = computeSharesAmounts(0n, [1, 2, 3]);
    expect(result).toEqual([0n, 0n, 0n]);
  });

  it("throws on negative weight", () => {
    expect(() => computeSharesAmounts(100n, [1, -1])).toThrow(
      "computeSharesAmounts: weight[1] must be a finite non-negative number"
    );
  });

  it("throws on zero total weight", () => {
    expect(() => computeSharesAmounts(100n, [0, 0])).toThrow(
      "computeSharesAmounts: weights must sum to a positive number"
    );
  });
});

describe("calculateSplit", () => {
  it("equal mode with valid inputs produces balanced result", () => {
    const result = calculateSplit("equal", "10.00", [
      { userId: "u1" },
      { userId: "u2" },
      { userId: "u3" },
    ]);
    expect(result.balance).toBe("balanced");
    expect(result.invalidRows).toEqual([]);
  });

  it("custom mode with invalid amount marks row as invalid", () => {
    const result = calculateSplit(
      "custom",
      "10.00",
      [
        { userId: "u1", amount: "3.00" },
        { userId: "u2", amount: "invalid" },
        { userId: "u3", amount: "4.00" },
      ]
    );
    expect(result.balance).toBe("invalid");
    expect(result.invalidRows).toContain(1);
  });

  it("percentage mode with exact 100% sum is balanced", () => {
    const result = calculateSplit(
      "percentage",
      "10.00",
      [
        { userId: "u1", percent: "33.33" },
        { userId: "u2", percent: "33.33" },
        { userId: "u3", percent: "33.34" },
      ]
    );
    expect(result.balance).toBe("balanced");
  });

  it("percentage mode with non-100% sum is under", () => {
    const result = calculateSplit(
      "percentage",
      "10.00",
      [
        { userId: "u1", percent: "50" },
        { userId: "u2", percent: "25" },
      ]
    );
    expect(result.balance).toBe("under");
  });
});

describe("evenSplitValues", () => {
  it("percentage mode with 3 people returns 33.34/33.33/33.33", () => {
    const result = evenSplitValues("percentage", "10.00", ["u1", "u2", "u3"]);
    expect(result).toHaveLength(3);
    expect(result[0].percent).toBe("33.34");
    expect(result[1].percent).toBe("33.33");
    expect(result[2].percent).toBe("33.33");
  });

  it("equal mode carries no per-row amount", () => {
    const result = evenSplitValues("equal", "10.00", ["u1", "u2"]);
    expect(result).toHaveLength(2);
    expect(result[0].amount).toBeUndefined();
    expect(result[1].amount).toBeUndefined();
  });

  it("custom mode returns amounts trimmed, no basis points", () => {
    const result = evenSplitValues("custom", "10.00", ["u1", "u2"]);
    expect(result).toHaveLength(2);
    expect(result[0].amount).toBe("5");
    expect(result[1].amount).toBe("5");
    expect(result[0].percent).toBeUndefined();
  });
});

describe("trimAmount", () => {
  it("drops trailing zeros from 7-decimal string", () => {
    expect(trimAmount("12.5000000")).toBe("12.5");
  });

  it("preserves string without trailing zeros", () => {
    expect(trimAmount("10.00")).toBe("10");
  });

  it("preserves integer-like strings", () => {
    expect(trimAmount("5")).toBe("5");
  });
});

function sumStroops(rows: Array<{ amount: string }>): bigint {
  return rows.reduce((sum, r) => sum + toStroops(r.amount), BigInt(0));
}
