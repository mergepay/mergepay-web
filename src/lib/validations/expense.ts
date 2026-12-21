import { z } from "zod";
import { SETTLEMENT_ASSETS } from "../constants";
import { isValidEd25519PublicKey } from "../strkey";
import { MAX_STROOPS } from "../validation";
import { mergepayMemoSchema } from "./memo";
import { countDecimalPlaces, getAssetDecimalPlaces } from "../amountSanitize";




/**
 * Comprehensive Zod schema for expense creation and split validation.
 * Enforces multi-field sum invariants using .refine()/.superRefine() to prevent rounding errors.
 *
 * Rules mirror the `CreateExpenseRequest` contract in `src/lib/types.ts`:
 * decimal-string amounts, Stellar asset codes, an optional issuer public
 * key, and a non-empty participant array.
 */
export const expenseShareSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string().optional(),
  percent: z.number().optional(),
});

/** Parse a Stellar 7-decimal amount string into stroop units (bigint). */
function parseUnits(value: string): bigint {
  const trimmed = value.trim();
  const [whole, fraction = ""] = trimmed.split(".");
  const padded = fraction.padEnd(7, "0").slice(0, 7);
  return BigInt(whole || "0") * 10_000_000n + BigInt(padded);
}

/** Render stroop units back to a plain decimal string (trailing zeros dropped). */
function unitsToDecimal(units: bigint): string {
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

/** Plain decimal amount (integer part + optional fraction), no sign/exponent. */
const plainAmount = /^\d+(?:\.\d+)?$/;

/**
 * Stellar asset codes are 1–12 alphanumeric characters (XLM, USDC, …).
 * Anything longer or containing symbols cannot exist on the network.
 */
const ASSET_CODE_PATTERN = /^[A-Za-z0-9]{1,12}$/;

/** Exactly the "plain number" error family the UI copy promises. */
const PLAIN_NUMBER = "Amount must be a plain number";

const MAX_PRECISION = "Amount must have at most 7 decimal places";

function hasControlCharacters(val: string): boolean {
  return /[\x00-\x1F\x7F-\x9F]/.test(val);
}

function sanitizeText(val: string): string {
  return val.replace(/[\x00-\x1F\x7F-\x9F]/g, "").trim();
}

const FULL_PERCENT_BP = 10000;

function checkSplitPercent(percent?: number): string | null {
  if (percent === undefined || isNaN(percent) || percent < 0 || percent > 100) {
    return "invalid";
  }
  return null;
}

function splitPercentMessage(issue: string): string {
  return "Enter a valid percentage between 0 and 100";
}

function formatBasisPoints(bp: number): string {
  return (bp / 100).toFixed(2);
}

export const expenseFormSchema = z
  .object({
    // Free text is checked for control characters on the trimmed input, then
    // sanitized (NFC, invisible/bidi-override characters stripped, whitespace
    // collapsed) *before* the length rules run, so a title made only of
    // zero-width characters is "required", not a blank row in every list.
    title: z
      .string()
      .trim()
      .refine((value) => !hasControlCharacters(value), "Title must not contain control characters")
      .transform(sanitizeText)
      .pipe(
        z
          .string()
          .min(1, "Title is required")
          .max(80, "Title must be 80 characters or fewer")
      ),
    description: z
      .string()
      .trim()
      .refine((value) => !hasControlCharacters(value), "Description must not contain control characters")
      .transform(sanitizeText)
      .pipe(
        z
          .string()
          .min(1, "Description cannot be empty")
          .max(500, "Description must be 500 characters or fewer")
      )
      .optional(),
    amount: z
      .string()
      // Pasted amounts often carry stray whitespace; it is not part of the value.
      .trim()
      .min(1, "Amount is required")
      .regex(/^\d+(?:\.\d{1,7})?$/, `${PLAIN_NUMBER} with at most 7 decimal places`) // strict positive decimal with up to 7 decimal places
      .refine((val) => { const num = parseFloat(val); return !isNaN(num) && num > 0; }, "Amount must be greater than zero")
      // The payload gate (`expenseCreationSchema`) rejects anything above the
      // int64 stroop ceiling; enforce it here too so the field is flagged
      // inline instead of failing only after submit.
      .refine(
        // Zod still runs this after the format check fails, so only measure
        // amounts that are well-formed (BigInt throws on "abc").
        (val) => !/^\d+(?:\.\d{1,7})?$/.test(val) || parseUnits(val) <= MAX_STROOPS,
        "Amount exceeds the maximum supported by Stellar"
      ),
    assetCode: z
      .string()
      .trim()
      .min(1, "Asset code is required")
      .regex(ASSET_CODE_PATTERN, "Asset code must be 1-12 letters or digits"),
    assetIssuer: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || isValidEd25519PublicKey(value),
        "Asset issuer must be a valid Stellar public key"
      )
      .transform((value) => (value === "" ? null : value))
      .nullable()
      .optional(),
    splitType: z.enum(["equal", "custom", "percentage"], {
      errorMap: () => ({ message: "Choose how to split this expense" }),
    }),
    shares: z.array(expenseShareSchema).min(1, "Select at least one participant"),
    payerUserId: z
      .string()
      .optional()
      .refine((value) => value === undefined || value.trim() !== "", "Choose who paid"),
    // Optional, but when present it must be a well-formed `MP:<code>` memo.
    // The character cap and the charset both come from `mergepayMemoSchema`,
    // which also enforces the 28-*byte* Stellar limit (characters alone let a
    // multi-byte memo through and get it rejected at submission instead).
    memo: mergepayMemoSchema.nullable().optional(),
    receiptUrl: z.string().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    // Reject duplicate participants before summing shares: a repeated user
    // id would otherwise double-count in custom/percentage splits.
    const seen = new Set<string>();
    for (let i = 0; i < data.shares.length; i++) {
      const id = data.shares[i].userId;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shares"],
          message: "A participant is selected more than once",
        });
        break;
      }
      seen.add(id);
    }

    // Validate amount > 0
    try {
      const totalUnits = parseUnits(data.amount);
      if (totalUnits <= 0n) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: "Amount must be greater than zero",
        });
        return;
      }

      if (data.splitType === "equal" && totalUnits < BigInt(data.shares.length)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: `Amount is too small to split between ${data.shares.length} people`,
        });
        return;
      }

      if (data.splitType === "custom") {
        let sum = 0n;
        for (let i = 0; i < data.shares.length; i++) {
          const share = data.shares[i];
          const value = share.amount?.trim() ?? "";
          if (value === "") {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", i, "amount"],
              message: "Enter an amount for every participant",
            });
            continue;
          }
          if (!plainAmount.test(value)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", i, "amount"],
              message: PLAIN_NUMBER,
            });
            continue;
          }
          const decimals = value.includes(".") ? value.split(".")[1].length : 0;
          if (decimals > 7) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", i, "amount"],
              message: MAX_PRECISION,
            });
            continue;
          }
          const shareUnits = parseUnits(value);
          if (shareUnits <= 0n) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", i, "amount"],
              message: "Share amount must be greater than zero",
            });
            continue;
          }
          sum += shareUnits;
        }

        if (sum !== totalUnits) {
          const diff = sum - totalUnits;
          const over = diff > 0n;
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["shares"],
            message: over
              ? `Custom shares are over by ${unitsToDecimal(diff)} — they must add up to ${unitsToDecimal(totalUnits)}`
              : `Custom shares are short by ${unitsToDecimal(-diff)} — they must add up to ${unitsToDecimal(totalUnits)}`,
          });
        }
      } else if (data.splitType === "percentage") {
        // Summed in basis points (integers) so 10.1 + 20.2 is exactly 30.30,
        // not 30.299999999999997.
        let percentSumBp = 0;
        for (let i = 0; i < data.shares.length; i++) {
          const share = data.shares[i];
          // A 0% row names a participant who owes nothing; NaN/Infinity can
          // arrive from a cleared or overflowing number input.
          const percentIssue = checkSplitPercent(share.percent);
          if (percentIssue) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", i, "percent"],
              message: splitPercentMessage(percentIssue),
            });
            continue;
          }
          percentSumBp += Math.round((share.percent as number) * 100);
        }

        if (percentSumBp !== FULL_PERCENT_BP) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["shares"],
            message: `Percentages add up to ${formatBasisPoints(percentSumBp)}% — they must add up to 100%`,
          });
        }
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Invalid amount format",
      });
    }
  });

export interface ExpenseFormAsset {
  code: string;
  issuer?: string | null;
  /**
   * Decimal places this asset accepts (0–7). Omitted means the default for
   * the code from `ASSET_DECIMAL_PLACES`, which is Stellar's 7-decimal max.
   */
  decimals?: number;
}

export function parseAmountStroops(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,7})?$/.test(trimmed)) return null;
  try {
    return parseUnits(trimmed);
  } catch {
    return null;
  }
}

export function parsePercentBasisPoints(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (isNaN(num) || num < 0 || num > 100) return null;
  return Math.round(num * 100);
}

export type SplitBalance = "balanced" | "under" | "over" | "invalid";

export interface SplitCalculation {
  mode: "equal" | "custom" | "percentage";
  balance: SplitBalance;
  totalStroops: bigint | null;
  allocatedStroops: bigint;
  remainingStroops: bigint;
  percentTotalBp?: number | null;
  allocations?: readonly { userId?: string; amount?: string; percent?: string }[];
  totalAmount?: string;
  sumAmount?: string;
  rows?: Array<{ userId: string; amount?: string; basisPoints?: number }>;
}

export interface SplitCalculationRow {
  userId: string;
  amount?: string;
  basisPoints?: number;
}

export function calculateSplit(
  mode: "equal" | "custom" | "percentage",
  totalAmountStr: string,
  allocations: readonly { amount?: string; percent?: string }[]
): SplitCalculation {
  const totalStroops = parseAmountStroops(totalAmountStr) ?? 0n;
  if (mode === "equal") {
    return {
      mode,
      balance: "balanced",
      totalStroops,
      allocatedStroops: totalStroops,
      remainingStroops: 0n,
    };
  }
  if (mode === "custom") {
    let sum = 0n;
    for (const alloc of allocations) {
      const s = parseAmountStroops(alloc.amount ?? "");
      if (s !== null) sum += s;
    }
    const diff = sum - totalStroops;
    return {
      mode,
      balance: diff === 0n ? "balanced" : diff < 0n ? "under" : "over",
      totalStroops,
      allocatedStroops: sum,
      remainingStroops: totalStroops - sum,
    };
  }
  let percentTotalBp = 0;
  for (const alloc of allocations) {
    const bp = parsePercentBasisPoints(alloc.percent ?? "");
    if (bp !== null) percentTotalBp += bp;
  }
  const bpDiff = percentTotalBp - FULL_PERCENT_BP;
  return {
    mode,
    balance: bpDiff === 0 ? "balanced" : bpDiff < 0 ? "under" : "over",
    totalStroops,
    allocatedStroops: 0n,
    remainingStroops: 0n,
    percentTotalBp,
    allocations,
  };
}

export interface ExpenseFormSchemaOptions {
  /** Current group roster; participant and payer ids must belong to it. */
  memberIds: readonly string[];
  /** Assets this form can submit. Defaults to the app's configured choices. */
  supportedAssets?: readonly ExpenseFormAsset[];
}

/**
 * Apply group and asset configuration checks to the shared expense schema.
 * Asset identity includes the issuer: a syntactically valid code alone does
 * not establish that a custom trustline asset is the one selected by the app.
 */
export function createExpenseFormSchema({
  memberIds,
  supportedAssets = SETTLEMENT_ASSETS,
}: ExpenseFormSchemaOptions) {
  const currentMembers = new Set(memberIds);

  return expenseFormSchema.superRefine((data, ctx) => {
    const selectedAsset = supportedAssets.find(
      (asset) =>
        asset.code === data.assetCode &&
        (asset.issuer ?? null) === (data.assetIssuer ?? null)
    );
    if (!selectedAsset) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.assetIssuer ? "assetIssuer" : "assetCode"],
        message: "Choose a supported asset and issuer combination",
      });
    } else {
      const expectedIssuer = selectedAsset.issuer ?? null;
      if (expectedIssuer && !isValidEd25519PublicKey(expectedIssuer)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["assetIssuer"],
          message: "The selected asset is missing a valid Stellar issuer",
        });
      }

      // Asset precision (#897): the base schema enforces Stellar's 7-decimal
      // ceiling; an asset configured with fewer decimals narrows it here, for
      // the total and for every custom share.
      const places = getAssetDecimalPlaces(selectedAsset.code, selectedAsset.decimals);
      const precisionMessage =
        places === 0
          ? `${selectedAsset.code} amounts must be whole numbers`
          : `${selectedAsset.code} amounts support at most ${places} decimal place${places === 1 ? "" : "s"}`;
      const tooPrecise = (value: string | undefined) => {
        const trimmed = value?.trim() ?? "";
        return plainAmount.test(trimmed) && countDecimalPlaces(trimmed) > places;
      };
      if (tooPrecise(data.amount)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["amount"], message: precisionMessage });
      }
      if (data.splitType === "custom") {
        data.shares.forEach((share, index) => {
          if (tooPrecise(share.amount)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", index, "amount"],
              message: precisionMessage,
            });
          }
        });
      }
    }

    if (data.payerUserId && !currentMembers.has(data.payerUserId.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payerUserId"],
        message: "The selected payer is not a member of this group",
      });
    }

    data.shares.forEach((share, index) => {
      if (!currentMembers.has(share.userId.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shares", index, "userId"],
          message: "Selected participant is not a member of this group",
        });
      }
    });
  });
}

/**
 * One participant row in the split calculator. Both inputs are kept as the
 * raw strings the user typed; only the field for the active mode is checked.
 */
export const splitAllocationSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string(),
  percent: z.string(),
});

/**
 * Validates the split calculator form used by React Hook Form. The expense
 * total is part of the form values so the resolver can compare the rows
 * against it; the sum checks reuse `calculateSplit`, which works in stroops
 * and basis points so no rounding error can slip through.
 */
export const splitCalculatorSchema = z
  .object({
    totalAmount: z.string(),
    mode: z.enum(["equal", "custom", "percentage"]),
    allocations: z.array(splitAllocationSchema).min(1, "Select at least one participant"),
  })
  .superRefine((data, ctx) => {
    const total = parseAmountStroops(data.totalAmount);
    if (total === null || total <= 0n) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalAmount"],
        message: "Enter the expense amount first",
      });
      return;
    }

    if (data.mode === "equal") {
      if (total < BigInt(data.allocations.length)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["allocations"],
          message: `Amount is too small to split between ${data.allocations.length} people`,
        });
      }
      return;
    }

    data.allocations.forEach((row, i) => {
      if (data.mode === "custom") {
        const value = row.amount.trim();
        if (value === "") {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocations", i, "amount"], message: "Enter an amount" });
        } else if (!plainAmount.test(value)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocations", i, "amount"], message: PLAIN_NUMBER });
        } else if (parseAmountStroops(value) === null) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocations", i, "amount"], message: MAX_PRECISION });
        }
      } else {
        const value = row.percent.trim();
        if (value === "") {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocations", i, "percent"], message: "Enter a percentage" });
        } else if (parsePercentBasisPoints(value) === null) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["allocations", i, "percent"],
            message: "Use 0–100 with at most 2 decimals",
          });
        }
      }
    });

    const calc = calculateSplit(data.mode, data.totalAmount, data.allocations);
    if (calc.balance === "under" || calc.balance === "over") {
      const messageText = describeSplitImbalance(calc) ?? "Split does not add up";
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allocations"],
        message: messageText,
      });
      // Also attach explicit error metadata/badges support for custom split remainder or percentage sum mismatch
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalAmount"],
        message: messageText,
      });
    }
  });

export type SplitCalculatorValues = z.infer<typeof splitCalculatorSchema>;

/**
 * Human copy for an unbalanced split, shared by the zod issue and the live
 * warning banner so both always say the same thing. `null` when balanced.
 */
export function describeSplitImbalance(calc: SplitCalculation): string | null {
  if (calc.balance !== "under" && calc.balance !== "over") return null;
  if (calc.mode === "percentage") {
    const sum = calc.percentTotalBp ?? 0;
    const gap = Math.abs(FULL_PERCENT_BP - sum);
    return `Percentages add up to ${formatBasisPoints(sum)}% — ${formatBasisPoints(gap)}% ${
      calc.balance === "under" ? "left to assign" : "too much"
    }. They must total 100%.`;
  }
  const total = calc.totalStroops ?? 0n;
  const gap = calc.remainingStroops < 0n ? -calc.remainingStroops : calc.remainingStroops;
  return `Amounts add up to ${unitsToDecimal(calc.allocatedStroops)} — ${unitsToDecimal(gap)} ${
    calc.balance === "under" ? "left to assign" : "over"
  }. They must total ${unitsToDecimal(total)}.`;
}
export type ExpenseFormValues = z.infer<ReturnType<typeof createExpenseFormSchema>>;
