import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeSharesAmounts,
  splitEqual,
  splitByPercentage,
  toStroops,
  fromStroops,
} from "../split";
import {
  convertBalanceAmount,
  assetExchangeRates,
  formatBalanceWithFiat,
} from "../currencyConversion";
import { convertAmount } from "../exchange";

describe("currency conversion and split calculation utils (#1065)", () => {
  it("covers equal splits with exact remainder distribution", () => {
    const equal = splitEqual("10.00", ["a", "b", "c"]);
    assert.deepEqual(equal.map((s) => s.amount), ["3.3333334", "3.3333333", "3.3333333"]);
    const total = equal.reduce((sum, s) => sum + toStroops(s.amount), 0n);
    assert.equal(total, toStroops("10.00"));

    // smallest unit remainder goes to earliest participants
    assert.deepEqual(computeSharesAmounts(1n, [1, 1, 1]), [1n, 0n, 0n]);
  });

  it("covers percentage splits and exact remainder distribution", () => {
    const pct = splitByPercentage("100.00", [
      { userId: "a", percent: 33.33 },
      { userId: "b", percent: 33.33 },
      { userId: "c", percent: 33.34 },
    ]);
    assert.deepEqual(pct.map((s) => s.amount), ["33.3300000", "33.3300000", "33.3400000"]);
    const total = pct.reduce((sum, s) => sum + toStroops(s.amount), 0n);
    assert.equal(total, 333300000n + 333300000n + 333400000n);

    const uneven = splitByPercentage("0.01", [
      { userId: "a", percent: 50 },
      { userId: "b", percent: 50 },
    ]);
    assert.deepEqual(uneven.map((s) => s.amount), ["0.0050000", "0.0050000"]);
  });

  it("handles rounding edge cases without precision loss", () => {
    // repeating cross-rate conversion stays exact in stroops
    assert.equal(convertAmount("1", "XLM", "USDC", { "XLM-USDC": 0.00000019 }), "0.0000002");
    const rates = assetExchangeRates({ xlm: 0.12, usdc: 1 });
    assert.equal(convertBalanceAmount("100", "XLM", "USDC", rates), "12.0000000");

    // negative balances preserve sign without float drift
    assert.equal(convertBalanceAmount("-100.0000000", "XLM", "USDC", rates), "-12.0000000");

    const fiat = formatBalanceWithFiat("10", "XLM", { rates: { XLM: 0.1234567 }, fiatDecimals: 4 });
    assert.equal(fiat.fiatText, "~$1.2346 USD");

    // round-trip through stroops preserves 7-decimal precision
    const original = "1234.5678901";
    const shares = splitEqual(original, ["a", "b", "c"]);
    for (const s of shares) {
      assert.equal(fromStroops(toStroops(s.amount)), s.amount);
    }
    assert.equal(shares.reduce((sum, s) => sum + toStroops(s.amount), 0n), toStroops(original));
  });

  it("handles zero-amount edge cases", () => {
    assert.deepEqual(splitEqual("0", ["a", "b"]), [
      { userId: "a", amount: "0.0000000" },
      { userId: "b", amount: "0.0000000" },
    ]);
    assert.deepEqual(splitByPercentage("0", [{ userId: "a", percent: 100 }]), [
      { userId: "a", amount: "0.0000000" },
    ]);
    const zeroFiat = formatBalanceWithFiat("0", "XLM", { rates: { XLM: 0.12 } });
    assert.equal(zeroFiat.fiatText, "~$0.00 USD");
  });
});
