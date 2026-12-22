"use client";

import { useCallback, useState } from "react";
import { z } from "zod";
import { sanitizePastedAmount, getAssetDecimalPlaces } from "@/lib/amountSanitize";

export interface UseCurrencyInputOptions {
  assetCode?: string;
  initialValue?: string;
  allowZero?: boolean;
}

export function createCurrencyInputSchema(assetCode = "XLM", allowZero = false) {
  const maxDecimals = getAssetDecimalPlaces(assetCode);
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return z
    .string()
    .trim()
    .min(1, "Amount is required")
    .refine((val) => pattern.test(val), {
      message: `Enter a valid amount with at most ${maxDecimals} decimal places`,
    })
    .refine((val) => (allowZero ? Number(val) >= 0 : Number(val) > 0), {
      message: allowZero ? "Amount must not be negative" : "Amount must be greater than zero",
    });
}

/**
 * Locale-agnostic currency input hook with asset precision validation and
 * mobile decimal keyboard attributes (#1047).
 */
export function useCurrencyInput({
  assetCode = "XLM",
  initialValue = "",
  allowZero = false,
}: UseCurrencyInputOptions = {}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);

  const validate = useCallback(
    (candidate: string) => {
      const schema = createCurrencyInputSchema(assetCode, allowZero);
      const parsed = schema.safeParse(candidate);
      const message = parsed.success ? null : parsed.error.issues[0]?.message ?? "Invalid amount";
      setError(message);
      return parsed.success;
    },
    [assetCode, allowZero]
  );

  const onChange = useCallback(
    (raw: string) => {
      // Normalize locale comma decimals to dot before sanitizing
      const normalized = raw.replace(/,/g, ".");
      const result = sanitizePastedAmount(normalized, getAssetDecimalPlaces(assetCode));
      const sanitized = result.ok ? result.value : normalized.trim();
      setValue(sanitized);
      if (sanitized === "") {
        setError("Amount is required");
      } else {
        validate(sanitized);
      }
    },
    [assetCode, validate]
  );

  const reset = useCallback(() => {
    setValue(initialValue);
    setError(null);
  }, [initialValue]);

  return {
    value,
    error,
    isValid: error === null && value.trim().length > 0 && validateValueOnly(value, assetCode, allowZero),
    onChange,
    validate: () => validate(value),
    reset,
    inputProps: {
      type: "text" as const,
      inputMode: "decimal" as const,
      "aria-invalid": error !== null,
      value,
    },
  };
}

function validateValueOnly(value: string, assetCode: string, allowZero: boolean): boolean {
  return createCurrencyInputSchema(assetCode, allowZero).safeParse(value).success;
}
