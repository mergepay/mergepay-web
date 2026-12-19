/**
 * Stellar network asset formatting and memo parser utility functions.
 */

import { Asset } from "@stellar/stellar-sdk";
import { formatAssetAmount, formatAssetAmountText } from "../currency";
import { SETTLEMENT_MEMO_PREFIX } from "../constants";

/**
 * Format an expense code into a Mergepay memo string (`MP:<code>`).
 */
export function formatMergepayMemo(expenseCode: string): string {
  const trimmed = expenseCode.trim();
  if (!trimmed) {
    return `${SETTLEMENT_MEMO_PREFIX}`;
  }
  return `${SETTLEMENT_MEMO_PREFIX}${trimmed}`;
}

/**
 * Parse a memo string to extract the Mergepay expense code.
 * Returns null if the memo does not start with the prefix or is malformed/short.
 */
export function parseMergepayMemo(memo: string | null | undefined): string | null {
  if (!memo || typeof memo !== "string") {
    return null;
  }
  const trimmed = memo.trim();
  if (!trimmed.startsWith(SETTLEMENT_MEMO_PREFIX)) {
    return null;
  }
  const code = trimmed.slice(SETTLEMENT_MEMO_PREFIX.length).trim();
  if (!code) {
    return null;
  }
  return code;
}

/**
 * Check if a memo string is a valid Mergepay memo.
 */
export function isMergepayMemo(memo: string | null | undefined): boolean {
  return parseMergepayMemo(memo) !== null;
}

/**
 * Format a Stellar asset for display, handling native XLM vs custom issued assets.
 */
export function formatStellarAssetDisplay(
  amount: string | number | null | undefined,
  assetCode: string | null | undefined,
  assetIssuer?: string | null
): string {
  const code = assetCode ? assetCode.trim().toUpperCase() : "XLM";
  return formatAssetAmountText(amount, code);
}

/**
 * Create a Stellar SDK Asset instance from code and issuer.
 */
export function createStellarAsset(assetCode: string, assetIssuer?: string | null): Asset {
  const code = assetCode.trim().toUpperCase();
  return (code === "XLM" || !assetIssuer) ? Asset.native() : new Asset(code, assetIssuer.trim());
}

/**
 * Format an Asset instance or code/issuer into a display string.
 */
export function formatAsset(asset: Asset): string {
  if (asset.isNative()) {
    return "XLM";
  }
  return `${asset.getCode()}:${asset.getIssuer()}`;
}
