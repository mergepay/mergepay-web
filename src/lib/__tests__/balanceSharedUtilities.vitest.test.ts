import { describe, expect, it } from "vitest";
import { calculateSplit, toStroops } from "../split";

describe("shared balance calculation utilities (#1008)", () => {
  it("conserves exact stroop sum across uneven multi-member equal splits", () => {
    const result = calculateSplit("equal", "100.0000001", [
      { userId: "alice" },
      { userId: "bob" },
      { userId: "carol" },
    ]);
    const sum = result.rows.reduce((acc, s) => acc + (s.stroops ?? 0n), 0n);
    expect(sum).toBe(toStroops("100.0000001"));
    expect(result.rows.map((s) => s.stroops)).toEqual([333333334n, 333333334n, 333333333n]);
  });

  it("handles zero total amount across multiple members", () => {
    const result = calculateSplit("equal", "0", [{ userId: "alice" }, { userId: "bob" }]);
    expect(result.rows.every((s) => s.stroops === 0n)).toBe(true);
  });
});
