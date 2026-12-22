/**
 * Normalize whatever a failed mutation threw into one of a few outcomes the
 * user can act on, with a message that is safe to show.
 *
 * Mutations fail in a handful of ways that call for different words: the user
 * declined in their wallet (nothing was sent, try again when ready), the
 * request never got an answer (check the connection), the Mergepay API
 * refused it (say why, in the API's own words when it gave any), or something
 * else. Every mutation that reports an error should start here, so the same
 * failure reads the same way wherever it happens.
 *
 * Pure: never toasts or logs. Callers decide how loudly to say it.
 */

import {
  ApiRequestError,
  ApiValidationError,
  GENERIC_ERROR_MESSAGE,
  NETWORK_ERROR_MESSAGE,
  isAbortError,
} from "./errorHandler";

export type MutationErrorKind =
  /** The user refused the signature in their wallet. Nothing was sent. */
  | "declined"
  /** The request never got an answer: offline, DNS, dropped, or timed out. */
  | "network"
  /** The Mergepay API answered with an error. */
  | "api"
  /** Cancelled on purpose (unmount, superseded request). Say nothing. */
  | "aborted"
  /** Anything else. */
  | "unknown";

export interface MutationErrorView {
  kind: MutationErrorKind;
  /** What to show the user. Empty for `aborted`. */
  message: string;
  /** HTTP status for `api` errors, 0 for a request that never reached the server. */
  status?: number;
}

export const DECLINED_MESSAGE =
  "You declined the request in your wallet. Nothing was sent, so you can try again whenever you're ready.";

export const TIMEOUT_MESSAGE =
  "The request timed out. Check your connection and try again.";

/**
 * The message `parseErrorBody` in api.ts falls back to when an error response
 * carried no message of its own. It names a status code, not a reason, so it
 * is replaced by the caller's fallback rather than shown.
 */
const BODYLESS_API_MESSAGE = /^Request failed \(\d{3}\)$/;

/**
 * @param fallback What to say when the error carries no usable message of its
 *   own, e.g. "Settlement failed. Please try again."
 */
export function describeMutationError(
  error: unknown,
  fallback: string = GENERIC_ERROR_MESSAGE
): MutationErrorView {
  if (isAbortError(error)) return { kind: "aborted", message: "" };

  // Wallet errors are recognized by their stable code, so this module does
  // not need to import the wallet layer.
  if ((error as { code?: unknown } | null)?.code === "user_rejected") {
    return { kind: "declined", message: DECLINED_MESSAGE };
  }

  if (error instanceof ApiRequestError) {
    if (error.status === 0) {
      return { kind: "network", message: NETWORK_ERROR_MESSAGE, status: 0 };
    }
    const own = error.message.trim();
    return {
      kind: "api",
      status: error.status,
      message: own && !BODYLESS_API_MESSAGE.test(own) ? own : fallback,
    };
  }

  if (error instanceof ApiValidationError) {
    return { kind: "api", status: error.status, message: error.message };
  }

  if ((error as { name?: unknown } | null)?.name === "ApiTimeoutError") {
    return { kind: "network", message: TIMEOUT_MESSAGE };
  }

  // `fetch` rejects with a TypeError when the request could not be made at
  // all; its text varies by browser ("Failed to fetch", "Load failed", ...).
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
    return { kind: "network", message: NETWORK_ERROR_MESSAGE };
  }

  if (error instanceof Error && error.message.trim()) {
    return { kind: "unknown", message: error.message.trim() };
  }
  return { kind: "unknown", message: fallback };
}
