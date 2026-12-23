import { toast } from "sonner";
import { WalletError, type WalletErrorCode } from "@/lib/stellar";

export type StellarErrorCategory =
  | "user_rejected"
  | "missing_trustline"
  | "low_balance"
  | "network_timeout"
  | "network_mismatch"
  | "wallet_locked"
  | "wallet_not_installed"
  | "unknown";

export interface ParsedStellarError {
  category: StellarErrorCategory;
  title: string;
  message: string;
  recoveryStep: string;
  severity: "info" | "warning" | "error";
  rawCode?: string;
}

interface HorizonResultCodes {
  transaction?: string;
  operations?: string[];
}

function extractHorizonMetadata(error: unknown): {
  status?: number;
  resultCodes?: HorizonResultCodes;
  rawMessage: string;
} {
  if (typeof error === "string") {
    return { rawMessage: error };
  }
  if (error instanceof Error) {
    const withResponse = error as Error & {
      status?: number;
      response?: {
        status?: number;
        data?: {
          title?: string;
          detail?: string;
          extras?: { result_codes?: HorizonResultCodes };
        };
      };
    };
    const status = withResponse.response?.status ?? withResponse.status;
    const resultCodes = withResponse.response?.data?.extras?.result_codes;
    const detail =
      withResponse.response?.data?.detail ??
      withResponse.response?.data?.title ??
      error.message;
    return { status, resultCodes, rawMessage: detail || error.message };
  }
  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    const response = obj.response as
      | {
          status?: number;
          data?: {
            title?: string;
            detail?: string;
            extras?: { result_codes?: HorizonResultCodes };
          };
        }
      | undefined;
    const status =
      typeof response?.status === "number"
        ? response.status
        : typeof obj.status === "number"
          ? obj.status
          : undefined;
    const resultCodes = response?.data?.extras?.result_codes;
    const rawMessage =
      typeof obj.message === "string"
        ? obj.message
        : typeof obj.error === "string"
          ? obj.error
          : typeof response?.data?.detail === "string"
            ? response.data.detail
            : "";
    return { status, resultCodes, rawMessage };
  }
  return { rawMessage: "" };
}

function mapWalletCode(code: WalletErrorCode, customMessage?: string): ParsedStellarError {
  switch (code) {
    case "user_rejected":
      return {
        category: "user_rejected",
        title: "Request cancelled",
        message: "You cancelled the wallet request. No transaction was submitted.",
        recoveryStep: "You can try again whenever you're ready.",
        severity: "info",
        rawCode: code,
      };
    case "locked":
      return {
        category: "wallet_locked",
        title: "Wallet locked",
        message: "Your Freighter wallet is locked.",
        recoveryStep: "Unlock Freighter and try connecting again.",
        severity: "warning",
        rawCode: code,
      };
    case "not_installed":
      return {
        category: "wallet_not_installed",
        title: "Freighter not found",
        message: "The Freighter browser extension isn't installed.",
        recoveryStep: "Install Freighter from freighter.app, then reconnect.",
        severity: "warning",
        rawCode: code,
      };
    case "network_mismatch":
      return {
        category: "network_mismatch",
        title: "Wrong Stellar network",
        message: customMessage || "Your wallet is connected to a different Stellar network.",
        recoveryStep: "Switch networks in Freighter to match Mergepay and retry.",
        severity: "warning",
        rawCode: code,
      };
    case "network":
      return {
        category: "network_timeout",
        title: "Network error",
        message: "Couldn't reach the Stellar network or wallet extension.",
        recoveryStep: "Check your internet connection and try again in a moment.",
        severity: "error",
        rawCode: code,
      };
    default:
      return {
        category: "unknown",
        title: "Wallet error",
        message: "Something went wrong while communicating with your wallet.",
        recoveryStep: "Please retry the action or reconnect Freighter.",
        severity: "error",
        rawCode: code,
      };
  }
}

/**
 * Parses Stellar SDK, Horizon HTTP, and Freighter wallet errors into
 * standardized, actionable user-facing copy.
 */
export function parseStellarError(error: unknown): ParsedStellarError {
  if (error instanceof WalletError) {
    return mapWalletCode(error.code, error.message);
  }

  const { status, resultCodes, rawMessage } = extractHorizonMetadata(error);
  const opCodes = (resultCodes?.operations ?? []).map((c) => c.toLowerCase());
  const txCode = (resultCodes?.transaction ?? "").toLowerCase();
  const lower = rawMessage.toLowerCase();

  // 1. User rejection (polite non-blocking info)
  if (
    /user (denied|declined|cancelled|canceled|rejected)|user closed (the )?popup|request was rejected|cancelled? by user/i.test(
      rawMessage
    )
  ) {
    return mapWalletCode("user_rejected");
  }

  // 2. Missing trustline
  if (
    opCodes.includes("op_no_trust") ||
    opCodes.includes("op_src_no_trust") ||
    /op_no_trust|op_src_no_trust|missing trustline|no trustline|trustline (missing|required)/i.test(
      lower
    )
  ) {
    return {
      category: "missing_trustline",
      title: "Asset trustline required",
      message: "This Stellar account does not have a trustline for the selected asset yet.",
      recoveryStep:
        "Add the asset trustline in Freighter or from Settings > Assets, then retry.",
      severity: "warning",
      rawCode: opCodes.find((c) => c.includes("trust")) ?? "op_no_trust",
    };
  }

  // 3. Low balance / insufficient reserve
  if (
    txCode === "tx_insufficient_balance" ||
    opCodes.includes("op_underfunded") ||
    opCodes.includes("op_low_reserve") ||
    /tx_insufficient_balance|op_underfunded|op_low_reserve|insufficient (xlm )?(balance|reserve|funds)/i.test(
      lower
    )
  ) {
    return {
      category: "low_balance",
      title: "Insufficient balance",
      message:
        "Your account doesn't have enough balance or XLM base reserve to cover this transaction.",
      recoveryStep: "Fund your Stellar account with XLM or the settlement asset and try again.",
      severity: "error",
      rawCode: txCode || opCodes[0] || "tx_insufficient_balance",
    };
  }

  // 4. Wallet locked / not installed / network mismatch
  if (/locked|unlock (your )?(freighter|wallet)/i.test(lower)) {
    return mapWalletCode("locked");
  }
  if (/not installed|extension not found/i.test(lower)) {
    return mapWalletCode("not_installed");
  }
  if (/network mismatch|wrong network|passphrase/i.test(lower)) {
    return mapWalletCode("network_mismatch");
  }

  // 5. Network timeout / Horizon transient failures
  if (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    /timeout|timed out|econnaborted|failed to fetch|network error|connection refused|unreachable|tx_bad_seq/i.test(
      lower
    )
  ) {
    return {
      category: "network_timeout",
      title: status === 429 ? "Too many requests" : "Stellar network unavailable",
      message:
        status === 429
          ? "Horizon rate-limited this request."
          : "The Stellar network took too long to respond.",
      recoveryStep: "Wait a few seconds and retry the request.",
      severity: "error",
      rawCode: status ? `HTTP_${status}` : txCode || "network_timeout",
    };
  }

  return {
    category: "unknown",
    title: "Transaction failed",
    message: "An unexpected Stellar error occurred.",
    recoveryStep: "Please try again or check your wallet status.",
    severity: "error",
    rawCode: txCode || (status ? `HTTP_${status}` : undefined),
  };
}

/**
 * Parses a Stellar/Freighter error and presents it through the app's
 * Sonner toast system with appropriate severity and recovery copy.
 */
export function showStellarErrorToast(error: unknown): ParsedStellarError {
  const parsed = parseStellarError(error);
  const options = {
    description: `${parsed.message} ${parsed.recoveryStep}`,
    duration: parsed.severity === "info" ? 4000 : 7000,
  };

  if (parsed.severity === "info") {
    toast.info(parsed.title, options);
  } else if (parsed.severity === "warning") {
    toast.warning(parsed.title, options);
  } else {
    toast.error(parsed.title, options);
  }

  return parsed;
}

