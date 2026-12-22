import { SETTLEMENT_ASSETS } from "./constants";
import { assetAmountError } from "./validations/assetAmount";

const STELLAR_MAX_DECIMALS = 7;

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Settlement amount check. Delegates to the shared exact-stroop validator
 * (#1023) so amounts above Stellar's int64 ceiling are caught here instead
 * of failing on-chain, with the same messages as before for every other case.
 */
export function validateStellarAmount(amount: string): ValidationResult {
  const error = assetAmountError(amount, { decimals: STELLAR_MAX_DECIMALS });
  return error ? { valid: false, error } : { valid: true };
}

export function validateSettlementAsset(
  assetCode: string,
  assetIssuer: string | null
): ValidationResult {
  const supported = SETTLEMENT_ASSETS.some(
    (a) => a.code === assetCode && a.issuer === assetIssuer
  );
  if (!supported) {
    return {
      valid: false,
      error: `Asset ${assetCode} is not supported for settlement`,
    };
  }
  return { valid: true };
}

export function validateSettlementInput(params: {
  amount: string;
  assetCode: string;
  assetIssuer?: string | null;
}): ValidationResult {
  const amountResult = validateStellarAmount(params.amount);
  if (!amountResult.valid) return amountResult;

  const assetResult = validateSettlementAsset(
    params.assetCode,
    params.assetIssuer ?? null
  );
  if (!assetResult.valid) return assetResult;

  return { valid: true };
}
