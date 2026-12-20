import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import {
  UserRejectedError,
  WalletLockedError,
  WalletNotInstalledError,
  NetworkMismatchError,
} from "../stellar";
import { parseStellarError, showStellarErrorToast } from "../stellarErrorParser";

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

describe("parseStellarError & showStellarErrorToast (#1000)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles user rejection silently/politely as info severity", () => {
    const fromClass = parseStellarError(new UserRejectedError());
    expect(fromClass.category).toBe("user_rejected");
    expect(fromClass.severity).toBe("info");
    expect(fromClass.title).toBe("Request cancelled");

    const fromPopupClose = parseStellarError(new Error("User closed the popup"));
    expect(fromPopupClose.category).toBe("user_rejected");
    expect(fromPopupClose.severity).toBe("info");

    showStellarErrorToast(new UserRejectedError());
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("maps missing trustline Horizon XDR result codes to asset setup guidance", () => {
    const horizonErr = Object.assign(new Error("Transaction failed"), {
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: {
              transaction: "tx_failed",
              operations: ["op_no_trust"],
            },
          },
        },
      },
    });

    const parsed = parseStellarError(horizonErr);
    expect(parsed.category).toBe("missing_trustline");
    expect(parsed.severity).toBe("warning");
    expect(parsed.recoveryStep).toMatch(/trustline/i);
    expect(parsed.rawCode).toBe("op_no_trust");

    showStellarErrorToast(horizonErr);
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it("maps low-balance and underfunded Horizon result codes to actionable error copy", () => {
    const insufficientErr = {
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: {
              transaction: "tx_insufficient_balance",
              operations: ["op_underfunded"],
            },
          },
        },
      },
    };

    const parsed = parseStellarError(insufficientErr);
    expect(parsed.category).toBe("low_balance");
    expect(parsed.severity).toBe("error");
    expect(parsed.message).toMatch(/balance/i);

    showStellarErrorToast(insufficientErr);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("maps Horizon 429 / 503 / 504 and network timeout errors cleanly", () => {
    const rateLimited = { response: { status: 429 } };
    expect(parseStellarError(rateLimited)).toMatchObject({
      category: "network_timeout",
      title: "Too many requests",
      rawCode: "HTTP_429",
    });

    const timeout = new Error("Request timed out (ECONNABORTED)");
    expect(parseStellarError(timeout).category).toBe("network_timeout");
  });

  it("maps WalletLockedError, WalletNotInstalledError, and NetworkMismatchError distinctly", () => {
    expect(parseStellarError(new WalletLockedError()).category).toBe("wallet_locked");
    expect(parseStellarError(new WalletNotInstalledError()).category).toBe("wallet_not_installed");
    expect(parseStellarError(new NetworkMismatchError("Stellar Testnet")).category).toBe(
      "network_mismatch"
    );
  });

  it("sanitizes unknown errors without leaking raw objects", () => {
    const parsed = parseStellarError({ unexpected: "raw-xdr-blob" });
    expect(parsed.category).toBe("unknown");
    expect(parsed.severity).toBe("error");
    expect(parsed.message).not.toContain("raw-xdr-blob");
  });
});

