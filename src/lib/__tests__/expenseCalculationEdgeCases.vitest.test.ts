import { describe, expect, it } from "vitest";
import { parseDecimalUnits, splitEqualUnits, AMOUNT_DECIMAL_PLACES } from "../expenseValidation";
import { toStroops } from "../split";

describe("core expense calculation edge cases (#1045)", () => {
  it("distributes uneven stroop remainders deterministically so sum equals total", () => {
    const total = parseDecimalUnits("10.0000001", AMOUNT_DECIMAL_PLACES);
    if (typeof total !== "bigint") {
      throw new Error(`Expected bigint, got ${String(total)}`);
    }
    const shares = splitEqualUnits(total, 3);
    expect(shares).toHaveLength(3);
    const sum = shares.reduce((acc, s) => acc + s, 0n);
    expect(sum).toBe(total);
  });

  it("handles zero-value splits cleanly across multiple members", () => {
    const shares = splitEqualUnits(0n, 4);
    expect(shares).toEqual([0n, 0n, 0n, 0n]);
  });

  it("converts 7-decimal Stellar amounts to exact integer stroops", () => {
    expect(toStroops("0.0000001")).toBe(1n);
    expect(toStroops("1.5")).toBe(15_000_000n);
    expect(toStroops(2.25)).toBe(22_500_000n);
  });
});
