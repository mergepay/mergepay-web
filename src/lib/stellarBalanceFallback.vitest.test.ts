import { describe, expect, it } from "vitest";
import { formatStellarBalanceWithFallback } from "../format";

describe("formatStellarBalanceWithFallback (#1012)", () => {
  it("formats valid XLM and USDC balances", () => {
    expect(formatStellarBalanceWithFallback("125.5", "XLM")).toContain("XLM");
    expect(formatStellarBalanceWithFallback(42.1234567, "USDC")).toContain("USDC");
  });

  it("returns explicit fallback when trustline is missing", () => {
    expect(
      formatStellarBalanceWithFallback("0", "USDC", { trustlineMissing: true })
    ).toBe("No trustline (USDC)");
    expect(
      formatStellarBalanceWithFallback(null, "USDC", {
        trustlineMissing: true,
        fallback: "Trustline required",
      })
    ).toBe("Trustline required");
  });

  it("handles NaN, null, and undefined gracefully without rendering NaN", () => {
    expect(formatStellarBalanceWithFallback(undefined, "XLM")).not.toContain("NaN");
    expect(formatStellarBalanceWithFallback(null, "USDC")).not.toContain("NaN");
    expect(formatStellarBalanceWithFallback("not-a-number", "XLM")).not.toContain("NaN");
  });
});
