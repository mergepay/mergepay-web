import { toast } from "sonner";
import { FREIGHTER_INSTALL_URL, type WalletErrorCode } from "@/lib/stellar";
import {
  mapWalletConnectionError,
  type WalletErrorContext,
} from "@/lib/stellar/walletErrors";
import type { WalletConnectionError } from "@/lib/types";

/**
 * Extra fields for a wallet error toast: the remediation line plus the
 * controls that perform it.
 */
export interface WalletToastOptions {
  description: string;
  duration: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

/**
 * Copy that tells the user exactly what to do before the next attempt.
 *
 * Some failures are end states rather than transient errors: retrying a
 * locked wallet, or a browser without the extension, produces the same
 * failure every time. The message names the step that changes the outcome —
 * `null` means the error message already tells the user what happened and
 * needs no extra line (a cancelled request, for example).
 */
export function walletRemediationDescription(
  code: WalletErrorCode
): string | null {
  switch (code) {
    case "locked":
      return "Please unlock Freighter and try again.";
    case "not_installed":
      return "Freighter isn't installed in this browser. Install it, then reconnect.";
    case "timeout":
      return "Freighter did not respond in time. Check the extension and try again.";
    default:
      return null;
  }
}

/** The toast options for `code`, or `null` when nothing needs adding. */
export function walletRemediationToast(
  code: WalletErrorCode
): WalletToastOptions | null {
  const description = walletRemediationDescription(code);
  if (!description) return null;

  const options: WalletToastOptions = { description, duration: 10_000 };
  if (code === "not_installed") {
    options.action = {
      label: "Get Freighter",
      onClick: () => {
        window.open(FREIGHTER_INSTALL_URL, "_blank", "noopener,noreferrer");
      },
    };
  }
  return options;
}

/**
 * Reports a wallet failure with its remediation line attached, so a locked
 * or missing Freighter never looks like an unexplained dead end.
 */
export function showWalletErrorToast(code: WalletErrorCode, message: string): void {
  const options = walletRemediationToast(code);
  if (options) {
    toast.error(message, options);
    return;
  }
  // User rejection is a distinct, non-blocking warning rather than an error
  if (code === "user_rejected") {
    toast.warning(message, { duration: 5000 });
    return;
  }
  toast.error(message);
}


/**
 * Show a normalized connection failure with its actionable guidance. When a
 * retry callback is supplied, retry-capable failures (locked, cancelled,
 * timeout, network, disconnected, unknown) include a one-click retry action;
 * a wrong-network failure directs the user to switch networks in Freighter.
 */
export function showWalletConnectionErrorToast(
  error: unknown,
  context: WalletErrorContext = {},
  onRetry?: () => void
): WalletConnectionError {
  const mapped = mapWalletConnectionError(error, context);
  const action = mapped.recoverable && onRetry
    ? {
        label: mapped.actionLabel ?? "Try again",
        onClick: onRetry,
      }
    : mapped.action === "install"
      ? {
          label: mapped.actionLabel ?? "Install Freighter",
          onClick: () => {
            if (typeof window !== "undefined") {
              window.open(
                mapped.installUrl ?? FREIGHTER_INSTALL_URL,
                "_blank",
                "noopener,noreferrer"
              );
            }
          },
        }
      : undefined;

  if (mapped.code === "user_rejected") {
    toast.warning(mapped.message, {
      description: mapped.guidance,
      duration: 5_000,
      ...(action ? { action } : {}),
    });
  } else {
    toast.error(mapped.message, {
      description: mapped.guidance,
      duration: 10_000,
      ...(action ? { action } : {}),
    });
  }

  return mapped;
}
