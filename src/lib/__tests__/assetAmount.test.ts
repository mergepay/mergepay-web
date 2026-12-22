/** Issue #1023 — exact Stellar asset amount validation and formatting. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ASSET_AMOUNT_MESSAGES as M,
  assetAmountError,
  assetAmountSchema,
  assetAmountToStroops,
  normalizeAssetAmount,
} from "../validations/assetAmount";
import { validateSettlementInput } from "../paymentValidation";

describe("assetAmountError (#1023)", () => {
  const cases: Array<[string | null | undefined, string | null]> = [
    ["", M.required],
    ["   ", M.required],
    [null, M.required],
    [undefined, M.required],
    ["-5", M.format],
    ["abc", M.format],
    ["1,234.56", M.format],
    ["1e-7", M.format],
    ["+3", M.format],
    [".5", M.format],
    ["0", M.zero],
    ["0.0000000", M.zero],
    ["1.12345678", M.precision(7)],
    ["0.00000001", M.precision(7)],
    ["1", null],
    ["1.", null],
    ["0.0000001", null],
    ["00042.50", null],
    ["922337203685.4775807", null], // int64 max stroops
    ["922337203685.4775808", M.tooLarge],
    ["99999999999999999999", M.tooLarge],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${expected ?? "valid"}`, () => {
      assert.equal(assetAmountError(input), expected);
    });
  }

  it("narrows precision for assets with fewer decimals", () => {
    assert.equal(assetAmountError("1.25", { decimals: 2 }), null);
    assert.equal(assetAmountError("1.255", { decimals: 2 }), "Amount must have at most 2 decimal places");
    assert.equal(assetAmountError("1.5", { decimals: 0 }), "Amount must be a whole number");
    assert.equal(assetAmountError("1.5", { decimals: 1 }), null);
  });

  it("rejects an out-of-range decimals option", () => {
    assert.throws(() => assetAmountError("1", { decimals: 8 }), RangeError);
    assert.throws(() => assetAmountError("1", { decimals: -1 }), RangeError);
  });
});

describe("assetAmountSchema (#1023)", () => {
  it("passes valid amounts and reports the helper's message", () => {
    assert.equal(assetAmountSchema().safeParse("42.5").success, true);
    const r = assetAmountSchema().safeParse("0");
    assert.equal(r.success, false);
    if (!r.success) assert.equal(r.error.issues[0].message, M.zero);
  });

  it("composes inside a react-hook-form object schema", async () => {
    const { z } = await import("zod");
    const form = z.object({ amount: assetAmountSchema({ decimals: 2 }) });
    const r = form.safeParse({ amount: "10.001" });
    assert.equal(r.success, false);
    if (!r.success) assert.deepEqual(r.error.issues[0].path, ["amount"]);
  });
});

describe("formatting helpers (#1023)", () => {
  it("converts to exact stroops without float drift", () => {
    assert.equal(assetAmountToStroops("0.1"), 1_000_000n);
    assert.equal(assetAmountToStroops("0.3"), 3_000_000n);
    assert.equal(assetAmountToStroops("922337203685.4775807"), 9223372036854775807n);
    assert.equal(assetAmountToStroops("-1"), null);
  });

  it("normalises to the API's seven-decimal form", () => {
    assert.equal(normalizeAssetAmount("00042.5"), "42.5000000");
    assert.equal(normalizeAssetAmount("1."), "1.0000000");
    assert.equal(normalizeAssetAmount("0.0000001"), "0.0000001");
    assert.throws(() => normalizeAssetAmount("0"), RangeError);
  });
});

describe("settlement integration (#1023)", () => {
  it("settlement input now rejects amounts above the int64 stroop ceiling", () => {
    const r = validateSettlementInput({ amount: "99999999999999999999", assetCode: "XLM", assetIssuer: null });
    assert.deepEqual(r, { valid: false, error: M.tooLarge });
  });
});
