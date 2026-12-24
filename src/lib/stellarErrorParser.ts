import { toast } from "sonner";
import { WalletError, type WalletErrorCode } from "@/lib/stellar";
import {
  BASE_RETRY_DELAY_MS,
  MAX_RETRY_DELAY_MS,
  retryDelayWithBackoff,
} from "./retryPolicy";

export type StellarErrorCategory =
  | "user_rejected"
  | "missing_trustline"
  | "low_balance"
  | "insufficient_fee"
  | "network_timeout"
  | "network_mismatch"
  | "wallet_locked"
  | "wallet_not_installed"
  | "submission_failed"
  | "unknown";

export interface ParsedStellarError {
  category: StellarErrorCategory;
  title: string;
  message: string;
  recoveryStep: string;
  severity: "info" | "warning" | "error";
  /** Whether an automated retry is safe and likely to help. */
  retryable: boolean;
  rawCode?: string;
}

interface HorizonResultCodes {
  transaction?: string;
  operations?: string[];
}

interface HorizonMetadata {
  status?: number;
  resultCodes?: HorizonResultCodes;
  rawMessage: string;
  rawCode: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readResultCodesFrom(data: unknown): HorizonResultCodes | undefined {
  if (!isRecord(data)) return undefined;
  const extras = isRecord(data.extras) ? data.extras : undefined;
  const codes = extras?.result_codes ?? data.result_codes;
  if (!isRecord(codes)) return undefined;

  const transaction =
    typeof codes.transaction === "string" ? codes.transaction : undefined;
  const operations = Array.isArray(codes.operations)
    ? codes.operations.filter((code): code is string => typeof code === "string")
    : undefined;

  if (!transaction && (!operations || operations.length === 0)) return undefined;
  return { transaction, operations };
}

function extractHorizonMetadata(error: unknown): HorizonMetadata {
  if (typeof error === "string") {
    return { rawMessage: error, rawCode: "" };
  }
  if (!isRecord(error)) {
    return { rawMessage: "", rawCode: "" };
  }

  const response = isRecord(error.response) ? error.response : undefined;
  const data = response && isRecord(response.data)
    ? response.data
    : isRecord(error.data)
      ? error.data
      : undefined;
  const status =
    typeof response?.status === "number"
      ? response.status
      : typeof error.status === "number"
        ? error.status
        : undefined;

  const resultCodes =
    readResultCodesFrom(data) ??
    readResultCodesFrom(response?.data) ??
    readResultCodesFrom(error);

  const detail =
    data && typeof data.detail === "string"
      ? data.detail
      : typeof error.detail === "string"
        ? error.detail
        : undefined;
  const title =
    data && typeof data.title === "string"
      ? data.title
      : typeof error.title === "string"
        ? error.title
        : undefined;
  const message =
    typeof error.message === "string"
      ? error.message
      : typeof error.error === "string"
        ? error.error
        : "";
  const rawMessage = detail ?? title ?? message;
  const rawCode = typeof error.code === "string" ? error.code : "";

  return { status, resultCodes, rawMessage, rawCode };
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
        retryable: false,
        rawCode: code,
      };
    case "locked":
      return {
        category: "wallet_locked",
        title: "Wallet locked",
        message: "Your Freighter wallet is locked.",
        recoveryStep: "Unlock Freighter and try connecting again.",
        severity: "warning",
        retryable: false,
        rawCode: code,
      };
    case "not_installed":
      return {
        category: "wallet_not_installed",
        title: "Freighter not found",
        message: "The Freighter browser extension isn't installed.",
        recoveryStep: "Install Freighter from freighter.app, then reconnect.",
        severity: "warning",
        retryable: false,
        rawCode: code,
      };
    case "network_mismatch":
      return {
        category: "network_mismatch",
        title: "Wrong Stellar network",
        message: customMessage || "Your wallet is connected to a different Stellar network.",
        recoveryStep: "Switch networks in Freighter to match Mergepay and retry.",
        severity: "warning",
        retryable: false,
        rawCode: code,
      };
    case "network":
    case "timeout":
      return {
        category: "network_timeout",
        title: "Network error",
        message: "Couldn't reach the Stellar network or wallet extension.",
        recoveryStep: "Check your internet connection and try again in a moment.",
        severity: "error",
        retryable: true,
        rawCode: code,
      };
    default:
      return {
        category: "unknown",
        title: "Wallet error",
        message: "Something went wrong while communicating with your wallet.",
        recoveryStep: "Please retry the action or reconnect Freighter.",
        severity: "error",
        retryable: false,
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

  const { status, resultCodes, rawMessage, rawCode } =
    extractHorizonMetadata(error);
  const opCodes = (resultCodes?.operations ?? []).map((code) =>
    code.toLowerCase()
  );
  const txCode = (resultCodes?.transaction ?? "").toLowerCase();
  const lower = rawMessage.toLowerCase();
  const searchText = `${rawMessage} ${rawCode}`;

  // 1. User rejection (polite non-blocking info, never auto-retried)
  if (
    /user (denied|declined|cancelled|canceled|rejected)|user closed (the )?popup|request was rejected|cancelled? by user|rejected by user/i.test(
      searchText
    )
  ) {
    return mapWalletCode("user_rejected");
  }

  // 2. Insufficient transaction fee (deterministic — needs a fee change)
  if (
    txCode === "tx_insufficient_fee" ||
    txCode === "tx_fee_bump_inner_insufficient_fee" ||
    opCodes.includes("op_insufficient_fee") ||
    /tx_insufficient_fee|tx_fee_bump_inner_insufficient_fee|op_insufficient_fee|insufficient (transaction )?fee|fee (is )?too low|max fee too low/i.test(
      searchText
    )
  ) {
    return {
      category: "insufficient_fee",
      title: "Insufficient transaction fee",
      message:
        "The network fee attached to this transaction is too low for current traffic.",
      recoveryStep:
        "Retry with a higher fee or wait for network congestion to ease, then try again.",
      severity: "error",
      retryable: false,
      rawCode:
        txCode ||
        opCodes.find((code) => code.includes("fee")) ||
        "tx_insufficient_fee",
    };
  }

  // 3. Missing trustline
  if (
    opCodes.includes("op_no_trust") ||
    opCodes.includes("op_src_no_trust") ||
    /op_no_trust|op_src_no_trust|missing trustline|no trustline|trustline (missing|required)/i.test(
      searchText
    )
  ) {
    return {
      category: "missing_trustline",
      title: "Asset trustline required",
      message: "This Stellar account does not have a trustline for the selected asset yet.",
      recoveryStep:
        "Add the asset trustline in Freighter or from Settings > Assets, then retry.",
      severity: "warning",
      retryable: false,
      rawCode: opCodes.find((code) => code.includes("trust")) ?? "op_no_trust",
    };
  }

  // 4. Low balance / insufficient reserve
  if (
    txCode === "tx_insufficient_balance" ||
    opCodes.includes("op_underfunded") ||
    opCodes.includes("op_low_reserve") ||
    /tx_insufficient_balance|op_underfunded|op_low_reserve|insufficient (xlm )?(balance|reserve|funds)/i.test(
      searchText
    )
  ) {
    return {
      category: "low_balance",
      title: "Insufficient balance",
      message:
        "Your account doesn't have enough balance or XLM base reserve to cover this transaction.",
      recoveryStep: "Fund your Stellar account with XLM or the settlement asset and try again.",
      severity: "error",
      retryable: false,
      rawCode: txCode || opCodes[0] || "tx_insufficient_balance",
    };
  }

  // 5. Wallet locked / not installed / network mismatch
  if (/locked|unlock (your )?(freighter|wallet)/i.test(searchText)) {
    return mapWalletCode("locked");
  }
  if (/not installed|extension not found/i.test(searchText)) {
    return mapWalletCode("not_installed");
  }
  if (/network mismatch|wrong network|passphrase/i.test(searchText)) {
    return mapWalletCode("network_mismatch");
  }

  // 6. Network timeout / transient Horizon failures (safe to retry)
  if (
    status === 408 ||
    status === 429 ||
    (status !== undefined && status >= 500 && status <= 599) ||
    /timeout|timed out|econnaborted|econnreset|econnrefused|enotfound|failed to fetch|fetch failed|load failed|network error|connection refused|unreachable|socket hang up|tx_bad_seq/i.test(
      searchText
    )
  ) {
    const title =
      status === 429
        ? "Too many requests"
        : status === 408
          ? "Request timed out"
          : "Stellar network unavailable";
    const message =
      status === 429
        ? "Horizon rate-limited this request. Retrying shortly should fix it."
        : status === 408
          ? "The Stellar request timed out before the network answered."
          : "The Stellar network took too long to respond. We can retry safely.";
    return {
      category: "network_timeout",
      title,
      message,
      recoveryStep: "Check your connection and retry in a moment.",
      severity: "error",
      retryable: true,
      rawCode: status ? `HTTP_${status}` : txCode || "network_timeout",
    };
  }

  // 7. Other transaction/submission failures reported by Horizon
  if (txCode || opCodes.length > 0) {
    const code = txCode || opCodes[0];
    return {
      category: "submission_failed",
      title: "Transaction rejected",
      message:
        "Stellar rejected this transaction before it could be applied. No funds moved.",
      recoveryStep:
        "Review the transaction details and try again, or open the transaction in an explorer for the exact error.",
      severity: "error",
      retryable: false,
      rawCode: code,
    };
  }

  return {
    category: "unknown",
    title: "Transaction failed",
    message: "An unexpected Stellar error occurred.",
    recoveryStep: "Please try again or check your wallet status.",
    severity: "error",
    retryable: false,
    rawCode: txCode || (status ? `HTTP_${status}` : undefined),
  };
}

/**
 * Whether retrying this error automatically is safe and likely to succeed.
 * User rejections, fee/balance problems, trustline issues and wallet state
 * errors are deterministic and must never be retried behind the user's back.
 */
export function isRetryableStellarError(error: unknown): boolean {
  return parseStellarError(error).retryable;
}

export type StellarRetrySleep = (
  ms: number,
  signal?: AbortSignal
) => Promise<void>;

export interface StellarRetryContext {
  /** 1-based retry number (1 for the first retry). */
  retry: number;
  /** 1-based attempt number that is about to run (2 for the first retry). */
  attempt: number;
  maxRetries: number;
  delayMs: number;
  error: unknown;
  parsed: ParsedStellarError;
}

export interface StellarRetryOptions {
  /** Maximum retries after the initial attempt. Defaults to 2 (3 attempts total). */
  maxRetries?: number;
  /** Delay before the first retry; doubles each time. Defaults to 1s. */
  baseDelayMs?: number;
  /** Cap for a single backoff wait. Defaults to 30s. */
  maxDelayMs?: number;
  /** Fraction (0-1) of each delay to randomise. Defaults to deterministic (0). */
  jitter?: number;
  /** Random source in [0, 1); injectable for deterministic tests. */
  random?: () => number;
  /** Waits between attempts; injectable for tests. Must reject when `signal` aborts. */
  sleep?: StellarRetrySleep;
  /** Whether the device is online. Retrying offline cannot succeed. */
  isOnline?: () => boolean;
  /** Optional cancellation for a pending wait. */
  signal?: AbortSignal;
  /** Optional override of the retry predicate. */
  shouldRetry?: (error: unknown, failureCount: number) => boolean;
  /** Called before each retry wait. */
  onRetry?: (context: StellarRetryContext) => void;
  /** Called when a retryable failure persisted through all retries. */
  onGiveUp?: (error: unknown, attempts: number) => void;
}

export const DEFAULT_STELLAR_MAX_RETRIES = 2;

function defaultIsOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const error = new Error("The transaction retry was aborted.");
  error.name = "AbortError";
  return error;
}

function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError(signal));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Run a Stellar submission operation with bounded exponential-backoff retries
 * for transient network/timeout failures.
 *
 * Deterministic failures — Freighter rejections, locked wallets, insufficient
 * fees, missing trustlines, low balances and rejected transactions — are thrown
 * on the first attempt so the user is never asked to approve the same action
 * repeatedly and no pointless network traffic is generated.
 */
export async function retryStellarSubmission<T>(
  operation: (attempt: number) => Promise<T>,
  options: StellarRetryOptions = {}
): Promise<T> {
  const maxRetries = Math.max(
    0,
    Math.floor(options.maxRetries ?? DEFAULT_STELLAR_MAX_RETRIES)
  );
  const baseDelayMs = options.baseDelayMs ?? BASE_RETRY_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? MAX_RETRY_DELAY_MS;
  const isOnline = options.isOnline ?? defaultIsOnline;
  const sleep = options.sleep ?? waitForRetry;
  let failureCount = 0;

  for (;;) {
    if (options.signal?.aborted) throw abortError(options.signal);
    try {
      return await operation(failureCount + 1);
    } catch (error) {
      const parsed = parseStellarError(error);
      const retryable = options.shouldRetry
        ? options.shouldRetry(error, failureCount)
        : isRetryableStellarError(error);

      if (!retryable || failureCount >= maxRetries || !isOnline()) {
        if (failureCount > 0) options.onGiveUp?.(error, failureCount + 1);
        throw error;
      }

      const delayMs = retryDelayWithBackoff(failureCount, error, {
        baseDelayMs,
        maxDelayMs,
        jitter: options.jitter ?? 0,
        random: options.random,
      });
      failureCount += 1;
      options.onRetry?.({
        retry: failureCount,
        attempt: failureCount + 1,
        maxRetries,
        delayMs,
        error,
        parsed,
      });
      await sleep(delayMs, options.signal);
    }
  }
}

export type StellarErrorRetryHandler = () => void | Promise<void>;

export interface StellarErrorToastOptions {
  /** When provided, the toast includes a direct action button that calls this. */
  onRetry?: StellarErrorRetryHandler;
  retryLabel?: string;
  /** Optional Sonner toast id, useful for replacing a previous toast. */
  id?: string | number;
  /** Override the default display duration in milliseconds. */
  duration?: number;
}

/**
 * Whether the toast should attach a manual retry action. Automated retries are
 * gated by {@link isRetryableStellarError}; a manual click is also offered for
 * user cancellations and deterministic failures the user can fix first, except
 * when Freighter is missing altogether.
 */
export function shouldOfferStellarRetryAction(
  parsed: ParsedStellarError
): boolean {
  return parsed.category !== "wallet_not_installed";
}

/**
 * Parses a Stellar/Freighter error and presents it through the app's
 * Sonner toast system with appropriate severity and recovery copy.
 * When `options.onRetry` (or a callback as the second argument) is supplied,
 * the toast includes a direct retry action.
 */
export function showStellarErrorToast(
  error: unknown,
  optionsOrRetry?: StellarErrorToastOptions | StellarErrorRetryHandler
): ParsedStellarError {
  const options: StellarErrorToastOptions =
    typeof optionsOrRetry === "function"
      ? { onRetry: optionsOrRetry }
      : optionsOrRetry ?? {};

  const parsed = parseStellarError(error);
  const toastOptions: {
    description: string;
    duration: number;
    id?: string | number;
    action?: { label: string; onClick: () => void };
  } = {
    description: `${parsed.message} ${parsed.recoveryStep}`.trim(),
    duration: options.duration ?? (parsed.severity === "info" ? 4000 : 7000),
  };
  if (options.id !== undefined) toastOptions.id = options.id;
  if (options.onRetry && shouldOfferStellarRetryAction(parsed)) {
    const retry = options.onRetry;
    toastOptions.action = {
      label: options.retryLabel ?? "Try again",
      onClick: () => {
        void Promise.resolve(retry()).catch(() => undefined);
      },
    };
  }

  if (parsed.severity === "info") {
    toast.info(parsed.title, toastOptions);
  } else if (parsed.severity === "warning") {
    toast.warning(parsed.title, toastOptions);
  } else {
    toast.error(parsed.title, toastOptions);
  }

  return parsed;
}
