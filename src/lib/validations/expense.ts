import { z } from "zod";

import { SETTLEMENT_ASSETS } from "../constants";
import { isValidEd25519PublicKey } from "../strkey";
import { MAX_STROOPS } from "../validation";
import { mergepayMemoSchema } from "./memo";
import { countDecimalPlaces, getAssetDecimalPlaces } from "../amountSanitize";
import {
  checkSplitPercent,
  hasControlCharacters,
  sanitizeText,
  splitPercentMessage,
} from "./sanitize";
import {
  FULL_PERCENT_BP,
  calculateSplit,
  formatBasisPoints,
  parseAmountStroops,
  parsePercentBasisPoints,
  type SplitCalculation,
} from "../split";

export const expenseShareSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string().optional(),
  percent: z.number().optional(),
});

function parseUnits(value: string): bigint {
  const trimmed = value.trim();
  const [whole, fraction = ""] = trimmed.split(".");
  const padded = fraction.padEnd(7, "0").slice(0, 7);
  return BigInt(whole || "0") * 10_000_000n + BigInt(padded);
}

function unitsToDecimal(units: bigint): string {
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

const plainAmount = /^\d+(?:\.\d+)?$/;
const ASSET_CODE_PATTERN = /^[A-Za-z0-9]{1,12}$/;
const PLAIN_NUMBER = "Amount must be a plain number";
const MAX_PRECISION = "Amount must have at most 7 decimal places";

export const expenseFormSchema = z
  .object({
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
      .trim()
      .min(1, "Amount is required")
      .regex(/^\d+(?:\.\d{1,7})?$/, `${PLAIN_NUMBER} with at most 7 decimal places`)
      .refine((val) => { const num = parseFloat(val); return !isNaN(num) && num > 0; }, "Amount must be greater than zero")
      .refine(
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
    memo: mergepayMemoSchema.nullable().optional(),
    receiptUrl: z.string().nullable().optional(),
  })
  .superRefine((data, ctx) => {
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
        let percentSumBp = 0;
        for (let i = 0; i < data.shares.length; i++) {
          const share = data.shares[i];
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

export type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

export interface ExpenseFormAsset {
  code: string;
  issuer: string | null;
  decimals?: number;
}

export interface ExpenseFormSchemaOptions {
  memberIds: readonly string[];
  supportedAssets?: readonly ExpenseFormAsset[];
}

export function createExpenseFormSchema({ memberIds, supportedAssets = SETTLEMENT_ASSETS, }: ExpenseFormSchemaOptions) {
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

export const splitAllocationSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string(),
  percent: z.string(),
});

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
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalAmount"],
        message: messageText,
      });
    }
  });

export type SplitCalculatorValues = z.infer<typeof splitCalculatorSchema>;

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