/**
 * Pure helpers for proportional expense splits (issue #25).
 *
 * Goal: for any valid input, the returned amounts are integers that sum
 * exactly to the requested total. We achieve this with Hamilton's
 * largest-remainder method: each share gets `floor(total * weight / sum(weights))`,
 * and the leftover integer units are distributed one-by-one to the shares
 * with the largest fractional remainder. Ties on fractional remainder go to
 * the member with the lower index (the "first member" rule), guaranteeing
 * determinism for equal remainders.
 *
 * Helpers re-exported here:
 *  - `toStroops` / `fromStroops` — decimal-7 ↔ integer-stroops conversion.
 *    These used to be inlined in `src/lib/bulkSettle.ts`; once `split.ts`
 *    lands on main, neighbours can re-import the canonical version. Both
 *    forms stay byte-identical (decimal-7 output, "throw on garbage").
 *  - `roundRobinRemainder` — the lower-level round-robin utility called
 *    out by the issue's implementation guidance. Useful when callers
 *    already have an integer baseline and just need to push the leftover
 *    onto it deterministically.
 *
 * Kept dependency-free (no React, no network) so each rule can be
 * exercised by Vitest in isolation.
 */

// ---------------------------------------------------------------------------
import { parseExactDecimal } from "./money";

// Decimal-7 ↔ stroops (BigInt) helpers
// 1 XLM = 10,000,000 stroops. We always carry 7 decimal places on the wire.
// We avoid BigInt literal syntax (...n) so the source compiles against
// tsconfigs targeting ES2019 and below.
// ---------------------------------------------------------------------------

export const STROOPS_PER_UNIT = BigInt("10000000");
/** Internal scale for converting floating-point weights into BigInt-safe
 *  integers before the multiply/divide. 6 decimals of weight precision is
 *  enough for percent splits to two decimals plus any rounding slack. */
const WEIGHT_SCALE = 1_000_000;

/**
 * Convert a decimal amount (string or number) to integer stroops (BigInt),
 * so we can do exact comparisons without floating-point rounding.
 *
 * @example
 *   toStroops("1.5")       // → 15000000n
 *   toStroops("0.0000001") // → 1n
 */
export function toStroops(amount: string | number): bigint {
  if (typeof amount === "number" && !Number.isFinite(amount)) {
    throw new Error(`toStroops: invalid number`);
  }
  // Number callers historically receive seven-place rounding from toFixed;
  // string callers are parsed as exact user/API decimals and truncated at the
  // stroop boundary below.
  const raw = (typeof amount === "number" ? amount.toFixed(7) : amount).trim();
  if (!raw) throw new Error(`toStroops: empty amount`);

  // Keep the split calculator's historical parseFloat-like handling for
  // malformed values with more than one decimal point (for example,
  // "1.5.5" is interpreted as "1.5"). The input control rejects these
  // values, but callers of this low-level helper may still provide them.
  const firstDecimal = raw.indexOf(".");
  const secondDecimal = raw.indexOf(".", firstDecimal + 1);
  const normalizedRaw =
    secondDecimal === -1 ? raw : raw.slice(0, secondDecimal);

  // Parse through decimal digits, never floating-point multiplication. The
  // split calculator historically truncates beyond seven decimals; retain
  // that UI behavior while still avoiding binary drift and preserving signs.
  const parsed = parseExactDecimal(normalizedRaw, 30);
  if (!parsed.ok) throw new Error(`toStroops: invalid amount`);
  return parsed.value.scaled / BigInt(10) ** BigInt(23);
}

/**
 * Inverse of `toStroops`. Always returns 7-decimal precision (matches the
 * API contract in `src/lib/types.ts`: "Decimal string, e.g. '42.5000000'").
 * Negative inputs render with a leading "-".
 */
export function fromStroops(amount: bigint): string {
  if (typeof amount !== "bigint") {
    throw new Error("fromStroops: bigint required");
  }
  const negative = amount < BigInt(0);
  const abs = negative ? -amount : amount;
  const intPart = abs / STROOPS_PER_UNIT;
  const fracPart = abs % STROOPS_PER_UNIT;
  const fracStr = fracPart.toString().padStart(7, "0");
  return `${negative ? "-" : ""}${intPart}.${fracStr}`;
}

// ---------------------------------------------------------------------------
// Largest-remainder split (Hamilton's method)
// ---------------------------------------------------------------------------

/**
 * Distribute `total` stroops (BigInt) across `weights` (relative numbers)
 * such that the returned `amounts` are integers summing EXACTLY to `total`.
 *
 * Algorithm (Hamilton's largest-remainder method):
 *  1. Scale each weight to an integer (`weight × 1e6`) so BigInt divides
 *     carry no fractional drift.
 *  2. Compute `floor = (total × scaledWeight) / sumScaledWeights` for each i.
 *  3. Compute `fraction = (total × scaledWeight) mod sumScaledWeights`.
 *  4. The leftover `total − Σ floor` is distributed one unit at a time to
 *     indices with the highest `fraction`; ties go to the lower index.
 *
 * @example
 *   computeSharesAmounts(100n, [1, 1, 1])       // → [34n, 33n, 33n]
 *   computeSharesAmounts(100n, [33.33, 33.33, 33.34])
 *                                                 // → [33n, 33n, 34n]
 *   computeSharesAmounts(1n,   [1, 1])         // → [1n, 0n]
 *   computeSharesAmounts(0n,   [1, 2])         // → [0n, 0n]
 */
export function computeSharesAmounts(
  total: bigint,
  weights: number[]
): bigint[] {
  if (typeof total !== "bigint") {
    throw new Error("computeSharesAmounts: total must be bigint");
  }
  if (!Array.isArray(weights)) {
    throw new Error("computeSharesAmounts: weights must be array");
  }
  if (weights.length === 0) return [];
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(
        `computeSharesAmounts: weight[${i}] must be a finite non-negative number; got ${
          String(w)
        }`
      );
    }
  }
  if (total < BigInt(0)) {
    throw new Error("computeSharesAmounts: total must be non-negative");
  }
  if (total === BigInt(0)) return weights.map(() => BigInt(0));

  // Scale weights → integers so the BigInt divide can't drift.
  // WEIGHT_SCALE = 1_000_000 lets callers pass weights with up to 6
  // fractional digits (e.g. 33.333333). Multiplied values stay safely
  // within BigInt for any realistic Stellar amount.
  //
  // Numeric-boundary note: `Math.round(w * 1e6)` runs in Number space
  // before BigInt conversion. For w ≤ ~9e9 (covers all realistic Stellar
  // custom amounts and percentage splits — i.e. amount ≤ ~9B XLM or
  // percent 0..100) `w * 1e6` stays under Number.MAX_SAFE_INTEGER
  // (≈9.007e15). Above ~9e9 the multiply starts losing precision, so
  // call sites feeding absurdly large weights should pre-scale before
  // invoking this function.
  const scaled: bigint[] = weights.map((w) =>
    BigInt(Math.round(w * WEIGHT_SCALE))
  );
  const totalScaled: bigint = scaled.reduce((s, w) => s + w, BigInt(0));
  if (totalScaled === BigInt(0)) {
    throw new Error(
      "computeSharesAmounts: weights must sum to a positive number"
    );
  }

  // Step 2 + 3 — floor allocations and fractional remainders.
  const floor: bigint[] = scaled.map(
    (w) => (total * w) / totalScaled
  );
  const fractions: bigint[] = scaled.map(
    (w) => (total * w) % totalScaled
  );

  // Step 4 — distribute the leftover one stroop at a time.
  const allocated = floor.reduce((s, x) => s + x, BigInt(0));
  let remainder = total - allocated;
  if (remainder > BigInt(0)) {
    // Indices sorted by fraction descending; tiebreak by ascending index.
    const order = weights
      .map((_, i) => i)
      .sort((a, b) => {
        const diff = fractions[b] - fractions[a];
        if (diff !== BigInt(0)) {
          return diff > BigInt(0) ? 1 : -1;
        }
        return a - b;
      });
    let i = 0;
    while (remainder > BigInt(0)) {
      floor[order[i % order.length]] += BigInt(1);
      remainder -= BigInt(1);
      i += 1;
    }
  }

  return floor;
}

// ---------------------------------------------------------------------------
// Round-robin remainder (lower-level utility for non-largest-remainder cases)
// ---------------------------------------------------------------------------

/**
 * Mutate `amounts` by distributing `remainder` integer units one-by-one in
 * index order, wrapping back to 0 when `remainder > amounts.length`.
 *
 * Distinct from Hamilton's method: this gives every slot the same chance
 * (round-robin) rather than biasing toward the slots with the largest
 * fractional remainder. Useful when the caller has already accepted an
 * integer baseline and just needs to push the leftover onto it.
 *
 * Per the issue's implementation guidance (returns void per spec):
 *   "Add a utility function roundRobinRemainder(amounts: number[],
 *   remainder: number): void that distributes remainder one by one."
 */
export function roundRobinRemainder(
  amounts: number[],
  remainder: number
): void {
  if (!Array.isArray(amounts)) {
    throw new Error("roundRobinRemainder: amounts must be array");
  }
  if (!Number.isInteger(remainder) || remainder < 0) {
    throw new Error(
      "roundRobinRemainder: remainder must be a non-negative integer"
    );
  }
  if (remainder === 0 || amounts.length === 0) return;
  for (let i = 0; i < remainder; i++) {
    amounts[i % amounts.length] += 1;
  }
}

/**
 * Allocate an integer total evenly, assigning each indivisible leftover unit
 * to participants in input order. Using BigInt keeps cents and stroops exact
 * even when the total is larger than Number.MAX_SAFE_INTEGER.
 */
export function allocateEqualRemainder(total: bigint, participantCount: number): bigint[] {
  if (typeof total !== "bigint" || total < 0n) {
    throw new Error("allocateEqualRemainder: total must be a non-negative bigint");
  }
  if (!Number.isSafeInteger(participantCount) || participantCount < 0) {
    throw new Error("allocateEqualRemainder: participantCount must be a non-negative safe integer");
  }
  if (participantCount === 0) {
    if (total !== 0n) throw new Error("allocateEqualRemainder: cannot allocate a positive total to nobody");
    return [];
  }

  const count = BigInt(participantCount);
  const base = total / count;
  const remainder = Number(total % count);
  return Array.from({ length: participantCount }, (_, index) =>
    base + (index < remainder ? 1n : 0n)
  );
}

/** Convenience split functions utilizing computeSharesAmounts */
export function splitEqual(
  amount: string,
  participants: string[]
): Array<{ userId: string; amount: string }> {
  if (participants.length === 0) return [];
  const stroops = toStroops(amount);
  const shares = allocateEqualRemainder(stroops, participants.length);
  return participants.map((userId, i) => ({
    userId,
    amount: fromStroops(shares[i]),
  }));
}

export function splitByPercentage(
  amount: string,
  allocations: Array<{ userId: string; percent: number }>
): Array<{ userId: string; amount: string }> {
  const stroops = toStroops(amount);
  const weights = allocations.map((a) => a.percent);
  const shares = computeSharesAmounts(stroops, weights);
  return allocations.map((alloc, i) => ({
    userId: alloc.userId,
    amount: fromStroops(shares[i]),
  }));
}

export function splitByCustom(
  totalAmount: string,
  customShares: Array<{ userId: string; amount: string }>
): Array<{ userId: string; amount: string }> {
  return customShares.map((s) => ({
    userId: s.userId,
    amount: fromStroops(toStroops(s.amount)),
  }));
}

// ---------------------------------------------------------------------------
// Split calculator (issue #353)
//
// Drives the live summary in `SplitCalculator`: given the expense total and
// the raw strings a user typed for each participant, work out each share in
// stroops, how much of the total is still unallocated, and whether the split
// balances. Percentages are carried as integer basis points (1% = 100 bp) so
// "33.33 + 33.33 + 33.34" is compared exactly, never as a float.
// ---------------------------------------------------------------------------

export type SplitMode = "equal" | "custom" | "percentage";

/** 100% expressed in basis points. */
export const FULL_PERCENT_BP = 10_000;

export interface SplitRowInput {
  userId: string;
  /** Exact amount typed for `custom` mode. */
  amount?: string;
  /** Percentage typed for `percentage` mode (0–100, up to 2 decimals). */
  percent?: string;
}

export type SplitBalance = "balanced" | "under" | "over" | "invalid";

export interface SplitCalculationRow {
  userId: string;
  /** Share in stroops, `null` when this row's input is not a valid number. */
  stroops: bigint | null;
  /** 7-decimal share, `null` when `stroops` is `null`. */
  amount: string | null;
  /** Row percentage in basis points, `null` when not derivable. */
  basisPoints: number | null;
}

export interface SplitCalculation {
  mode: SplitMode;
  /** Expense total in stroops, `null` while the amount is empty or invalid. */
  totalStroops: bigint | null;
  rows: SplitCalculationRow[];
  allocatedStroops: bigint;
  /** `total − allocated`: positive means under-allocated, negative over. */
  remainingStroops: bigint;
  /** Sum of row percentages (percentage mode only). */
  percentTotalBp: number | null;
  /** Indices whose input could not be parsed. */
  invalidRows: number[];
  balance: SplitBalance;
  /** Total amount or count for sharing */
  totalStroopsOrAmount?: bigint | null;
}

const PLAIN_AMOUNT = /^\d+(?:\.\d{1,7})?$/;
const PLAIN_PERCENT = /^\d{1,3}(?:\.\d{1,2})?$/;

/** Parse a user-typed amount into stroops; `null` for empty or malformed input. */
export function parseAmountStroops(value: string | undefined | null): bigint | null {
  const trimmed = (value ?? "").trim();
  if (!PLAIN_AMOUNT.test(trimmed)) return null;
  return toStroops(trimmed);
}

/**
 * Parse a percentage ("33.33") into integer basis points (3333).
 * Returns `null` for empty input, more than 2 decimals, or values above 100.
 */
export function parsePercentBasisPoints(value: string | undefined | null): number | null {
  const trimmed = (value ?? "").trim();
  if (!PLAIN_PERCENT.test(trimmed)) return null;
  const [int, frac = ""] = trimmed.split(".");
  const bp = Number(int) * 100 + Number(frac.padEnd(2, "0"));
  return bp <= FULL_PERCENT_BP ? bp : null;
}

/** Render basis points as a percentage string, trailing zeros dropped (3333 → "33.33"). */
export function formatBasisPoints(bp: number): string {
  const sign = bp < 0 ? "-" : "";
  const abs = Math.abs(bp);
  const int = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0").replace(/0+$/, "");
  return frac ? `${sign}${int}.${frac}` : `${sign}${int}`;
}

function balanceOf(remaining: bigint): SplitBalance {
  if (remaining === BigInt(0)) return "balanced";
  return remaining > BigInt(0) ? "under" : "over";
}

/**
 * Compute a live split summary.
 *
 *  - `equal`: largest-remainder split of the total, always balanced.
 *  - `custom`: each typed amount is taken verbatim; the gap to the total is
 *    reported in `remainingStroops`.
 *  - `percentage`: rows are compared in basis points. When they add up to
 *    exactly 100% the amounts come from the largest-remainder method, so the
 *    shares sum to the total to the stroop. Otherwise each row is floored so
 *    the preview still shows what the typed percentages would produce.
 */
export function calculateSplit(
  mode: SplitMode,
  totalAmount: string,
  rows: SplitRowInput[]
): SplitCalculation {
  const zero = BigInt(0);
  const totalStroops = parseAmountStroops(totalAmount);
  const total = totalStroops ?? zero;
  const invalidRows: number[] = [];
  let out: SplitCalculationRow[];
  let percentTotalBp: number | null = null;

  if (mode === "equal") {
    const shares = rows.length > 0 ? allocateEqualRemainder(total, rows.length) : [];
    out = rows.map((row, i) => ({
      userId: row.userId,
      stroops: shares[i],
      amount: fromStroops(shares[i]),
      basisPoints: total > zero ? Number((shares[i] * BigInt(FULL_PERCENT_BP)) / total) : null,
    }));
  } else if (mode === "custom") {
    out = rows.map((row, i) => {
      const stroops = parseAmountStroops(row.amount);
      if (stroops === null) invalidRows.push(i);
      return {
        userId: row.userId,
        stroops,
        amount: stroops === null ? null : fromStroops(stroops),
        basisPoints:
          stroops !== null && total > zero
            ? Number((stroops * BigInt(FULL_PERCENT_BP)) / total)
            : null,
      };
    });
  } else {
    const bps = rows.map((row, i) => {
      const bp = parsePercentBasisPoints(row.percent);
      if (bp === null) invalidRows.push(i);
      return bp;
    });
    percentTotalBp = bps.reduce<number>((sum, bp) => sum + (bp ?? 0), 0);
    const exact =
      percentTotalBp === FULL_PERCENT_BP && invalidRows.length === 0
        ? computeSharesAmounts(total, bps as number[])
        : null;
    out = rows.map((row, i) => {
      const bp = bps[i];
      const stroops =
        bp === null ? null : exact ? exact[i] : (total * BigInt(bp)) / BigInt(FULL_PERCENT_BP);
      return {
        userId: row.userId,
        stroops,
        amount: stroops === null ? null : fromStroops(stroops),
        basisPoints: bp,
      };
    });
  }

  const allocatedStroops = out.reduce((sum, row) => sum + (row.stroops ?? zero), zero);
  const remainingStroops = total - allocatedStroops;

  let balance: SplitBalance;
  if (totalStroops === null || totalStroops <= zero || rows.length === 0 || invalidRows.length > 0) {
    balance = "invalid";
  } else if (mode === "percentage") {
    const gap = FULL_PERCENT_BP - (percentTotalBp ?? 0);
    balance = gap === 0 ? "balanced" : gap > 0 ? "under" : "over";
  } else {
    balance = balanceOf(remainingStroops);
  }

  return {
    mode,
    totalStroops,
    rows: out,
    allocatedStroops,
    remainingStroops,
    percentTotalBp,
    invalidRows,
    balance,
  };
}

/**
 * Even starting values for a mode, guaranteed to balance: exact amounts via
 * the largest-remainder split of the total, percentages via the same method
 * over 10,000 basis points (3 people → 33.34 / 33.33 / 33.33).
 */
export function evenSplitValues(
  mode: SplitMode,
  totalAmount: string,
  userIds: string[]
): SplitRowInput[] {
  if (userIds.length === 0) return [];
  const ones = userIds.map(() => 1);
  if (mode === "percentage") {
    const bps = computeSharesAmounts(BigInt(FULL_PERCENT_BP), ones);
    return userIds.map((userId, i) => ({ userId, percent: formatBasisPoints(Number(bps[i])) }));
  }
  const total = parseAmountStroops(totalAmount) ?? BigInt(0);
  const shares = allocateEqualRemainder(total, userIds.length);
  return userIds.map((userId, i) => ({
    userId,
    amount: mode === "custom" ? trimAmount(fromStroops(shares[i])) : undefined,
  }));
}

/** Drop trailing fractional zeros from a 7-decimal amount ("12.5000000" → "12.5"). */
export function trimAmount(amount: string): string {
  return amount.includes(".") ? amount.replace(/0+$/, "").replace(/\.$/, "") : amount;
}
