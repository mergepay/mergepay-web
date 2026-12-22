import { z } from "zod";
import { MAX_DECIMAL_PLACES, STELLAR_INT64_MAX_STROOPS } from "../money";

/**
 * Stellar asset amount validation and formatting (#1023).
 *
 * Amounts are checked on the string the user typed, with exact integer
 * stroop arithmetic: no `parseFloat`, so there is no binary drift and no
 * silent acceptance of values above Stellar's int64 stroop ceiling, which
 * the network would reject at submission.
 */

/** Plain non-negative decimal: digits, optional point, optional fraction. */
const PLAIN_AMOUNT = /^\d+(?:\.\d*)?$/;

export interface AssetAmountOptions {
  /** Decimal places the asset accepts, 0–7. Defaults to Stellar's 7. */
  decimals?: number;
}

export const ASSET_AMOUNT_MESSAGES = {
  required: "Amount is required",
  format: "Amount must be a positive number",
  zero: "Amount must be greater than zero",
  tooLarge: "Amount exceeds the maximum supported by Stellar",
  precision: (places: number) =>
    places === 0
      ? "Amount must be a whole number"
      : `Amount must have at most ${places} decimal place${places === 1 ? "" : "s"}`,
} as const;

function placesFor(options?: AssetAmountOptions): number {
  const places = options?.decimals ?? MAX_DECIMAL_PLACES;
  if (!Number.isInteger(places) || places < 0 || places > MAX_DECIMAL_PLACES) {
    throw new RangeError(`decimals must be an integer from 0 to ${MAX_DECIMAL_PLACES}`);
  }
  return places;
}

/** Exact stroops for a plain amount string, or `null` if it is not plain. */
export function assetAmountToStroops(raw: string): bigint | null {
  const value = raw.trim();
  if (!PLAIN_AMOUNT.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > MAX_DECIMAL_PLACES) return null;
  return BigInt(whole) * BigInt(10) ** BigInt(MAX_DECIMAL_PLACES) + BigInt(fraction.padEnd(MAX_DECIMAL_PLACES, "0") || "0");
}

/**
 * The first problem with `raw` as an amount of an asset with the given
 * precision, or `null` when it is a valid positive amount.
 */
export function assetAmountError(raw: string | null | undefined, options?: AssetAmountOptions): string | null {
  const places = placesFor(options);
  const value = (raw ?? "").trim();
  if (value === "") return ASSET_AMOUNT_MESSAGES.required;
  if (!PLAIN_AMOUNT.test(value)) return ASSET_AMOUNT_MESSAGES.format;
  const fraction = value.split(".")[1] ?? "";
  if (fraction.length > places) return ASSET_AMOUNT_MESSAGES.precision(places);
  const stroops = assetAmountToStroops(value);
  if (stroops === null) return ASSET_AMOUNT_MESSAGES.format;
  if (stroops === BigInt(0)) return ASSET_AMOUNT_MESSAGES.zero;
  if (stroops > STELLAR_INT64_MAX_STROOPS) return ASSET_AMOUNT_MESSAGES.tooLarge;
  return null;
}

/** Zod schema for a positive Stellar asset amount entered as a string. */
export function assetAmountSchema(options?: AssetAmountOptions) {
  const places = placesFor(options);
  return z.string().superRefine((value, ctx) => {
    const message = assetAmountError(value, { decimals: places });
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  });
}

/**
 * Canonical API form of a valid amount: seven fixed decimals, no leading
 * zeros ("00042.5" → "42.5000000"). Throws on an invalid amount.
 */
export function normalizeAssetAmount(raw: string, options?: AssetAmountOptions): string {
  const message = assetAmountError(raw, options);
  if (message) throw new RangeError(message);
  const stroops = assetAmountToStroops(raw) as bigint;
  const unit = BigInt(10) ** BigInt(MAX_DECIMAL_PLACES);
  return `${stroops / unit}.${(stroops % unit).toString().padStart(MAX_DECIMAL_PLACES, "0")}`;
}
