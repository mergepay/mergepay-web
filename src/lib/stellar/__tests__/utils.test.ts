import { describe, it, expect } from "vitest";
import {
  formatMergepayMemo,
  parseMergepayMemo,
  isMergepayMemo,
  formatStellarAssetDisplay,
  createStellarAsset,
} from "../utils";
import { SETTLEMENT_MEMO_PREFIX } from "../../constants";

describe("Stellar Memo Utilities", () => {
  it("formats mergepay memo correctly", () => {
    expect(formatMergepayMemo("ABC12345")).toBe(`${SETTLEMENT_MEMO_PREFIX}ABC12345`);
    expect(formatMergepayMemo("  xyz  ")).toBe(`${SETTLEMENT_MEMO_PREFIX}xyz`);
  });

  it("parses valid mergepay memos", () => {
    expect(parseMergepayMemo(`${SETTLEMENT_MEMO_PREFIX}EXPENSE1`)).toBe("EXPENSE1");
    expect(parseMergepayMemo(`  ${SETTLEMENT_MEMO_PREFIX}TEST99  `)).toBe("TEST99");
  });

  it("rejects malformed or non-mergepay memos", () => {
    expect(parseMergepayMemo(null)).toBeNull();
    expect(parseMergepayMemo(undefined)).toBeNull();
    expect(parseMergepayMemo("RANDOM_MEMO")).toBeNull();
    expect(parseMergepayMemo(SETTLEMENT_MEMO_PREFIX)).toBeNull();
    expect(parseMergepayMemo(`${SETTLEMENT_MEMO_PREFIX}   `)).toBeNull();
  });

  it("checks isMergepayMemo correctly", () => {
    expect(isMergepayMemo(`${SETTLEMENT_MEMO_PREFIX}VALID`)).toBe(true);
    expect(isMergepayMemo("INVALID")).toBe(false);
    expect(isMergepayMemo(null)).toBe(false);
  });
});

describe("Stellar Asset Utilities", () => {
  it("formats native and issued asset displays correctly", () => {
    expect(formatStellarAssetDisplay("100.50", "XLM")).toContain("100.50 XLM");
    expect(formatStellarAssetDisplay("50", "USDC")).toContain("50.00 USDC");
  });

  it("handles large numeric amounts and precisions with locale-aware formatting", () => {
    expect(formatStellarAssetDisplay("1234567.8912345", "XLM")).toContain("1,234,567.8912345");
    expect(formatStellarAssetDisplay("999999999.00", "USDC")).toContain("999,999,999.00");
  });

  it("creates Stellar SDK Asset instances", () => {
    const nativeAsset = createStellarAsset("XLM");
    expect(nativeAsset.isNative()).toBe(true);

    const issuedAsset = createStellarAsset("USDC", "GBBD47IF6LWK7P7M6SIYN6AMRXUY3XLZG3O5JAIJVMS2AIQ5UG6FXI");
    expect(issuedAsset.isNative()).toBe(false);
    expect(issuedAsset.getCode()).toBe("USDC");

    const fallbackNative = createStellarAsset("USDC", null);
    expect(fallbackNative.isNative()).toBe(true);
  });
});
