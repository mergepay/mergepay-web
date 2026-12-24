import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import {
  UserRejectedError,
  WalletLockedError,
  WalletNotInstalledError,
  NetworkMismatchError,
  submitSignedXdr,
} from "../stellar";
import {
  isRetryableStellarError,
  parseStellarError,
  retryStellarSubmission,
  showStellarErrorToast,
} from "../stellarErrorParser";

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

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("classifies insufficient fee and generic submission failures distinctly", () => {
    const insufficientFee = {
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: {
              transaction: "tx_insufficient_fee",
              operations: [],
            },
          },
        },
      },
    };

    const fee = parseStellarError(insufficientFee);
    expect(fee.category).toBe("insufficient_fee");
    expect(fee.severity).toBe("error");
    expect(fee.retryable).toBe(false);
    expect(fee.rawCode).toBe("tx_insufficient_fee");
    expect(fee.recoveryStep).toMatch(/fee/i);
    expect(isRetryableStellarError(insufficientFee)).toBe(false);

    const rejected = parseStellarError({
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: {
              transaction: "tx_failed",
              operations: ["op_bad_auth"],
            },
          },
        },
      },
    });
    expect(rejected.category).toBe("submission_failed");
    expect(rejected.retryable).toBe(false);
    expect(rejected.rawCode).toBe("tx_failed");
    expect(rejected.message).toMatch(/rejected/i);
  });

  it("marks network/timeout and Horizon transient failures retryable", () => {
    const timeout = new Error("Request timed out (ECONNABORTED)");
    expect(parseStellarError(timeout)).toMatchObject({
      category: "network_timeout",
      retryable: true,
    });
    expect(isRetryableStellarError(timeout)).toBe(true);
    expect(isRetryableStellarError({ response: { status: 503 } })).toBe(true);
    expect(isRetryableStellarError({ response: { status: 429 } })).toBe(true);
    expect(isRetryableStellarError(new UserRejectedError())).toBe(false);
  });

  it("attaches a direct retry action to the Sonner toast when appropriate", () => {
    const onRetry = vi.fn();
    showStellarErrorToast({ response: { status: 503 } }, { onRetry, id: "stellar-retry" });

    expect(toast.error).toHaveBeenCalledTimes(1);
    const [title, options] = vi.mocked(toast.error).mock.calls[0] as [
      string,
      { id?: string; description?: string; action?: { label: string; onClick: () => void } },
    ];
    expect(title).toBe("Stellar network unavailable");
    expect(options.id).toBe("stellar-retry");
    expect(options.action?.label).toBe("Try again");
    options.action?.onClick();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("offers a manual retry for a user-cancelled request without auto-retrying", () => {
    const onRetry = vi.fn();
    showStellarErrorToast(new UserRejectedError(), onRetry);

    expect(toast.info).toHaveBeenCalledTimes(1);
    const [, options] = vi.mocked(toast.info).mock.calls[0] as [
      string,
      { action?: { label: string; onClick: () => void } },
    ];
    expect(options.action?.label).toBe("Try again");
    options.action?.onClick();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("retryStellarSubmission (#799)", () => {
  it("retries transient network failures with bounded exponential backoff", async () => {
    const delays: number[] = [];
    const attempts: number[] = [];
    const onRetry = vi.fn();
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(
        Object.assign(new Error("Service unavailable"), {
          response: { status: 503 },
        })
      )
      .mockResolvedValueOnce("submitted");

    const result = await retryStellarSubmission(
      async (attempt) => {
        attempts.push(attempt);
        return operation();
      },
      {
        maxRetries: 3,
        baseDelayMs: 100,
        sleep: async (ms) => {
          delays.push(ms);
        },
        onRetry,
      }
    );

    expect(result).toBe("submitted");
    expect(attempts).toEqual([1, 2, 3]);
    expect(delays).toEqual([100, 200]);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry.mock.calls[0][0]).toMatchObject({
      retry: 1,
      attempt: 2,
      maxRetries: 3,
      delayMs: 100,
      parsed: { category: "network_timeout" },
    });
  });

  it("never retries Freighter user rejections or cancellations", async () => {
    const operation = vi.fn().mockRejectedValue(new UserRejectedError());
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryStellarSubmission(operation, { maxRetries: 3, sleep })
    ).rejects.toBeInstanceOf(UserRejectedError);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();

    const popupClose = vi.fn().mockRejectedValue(new Error("User closed the popup"));
    await expect(
      retryStellarSubmission(popupClose, { maxRetries: 3, sleep })
    ).rejects.toThrow(/User closed the popup/);
    expect(popupClose).toHaveBeenCalledTimes(1);
  });

  it("does not retry deterministic fee or transaction rejections", async () => {
    const feeError = Object.assign(new Error("Transaction failed"), {
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: { transaction: "tx_insufficient_fee" },
          },
        },
      },
    });
    const operation = vi.fn().mockRejectedValue(feeError);
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryStellarSubmission(operation, { maxRetries: 3, sleep })
    ).rejects.toBe(feeError);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("stops after maxRetries and reports the exhausted attempts", async () => {
    const failure = Object.assign(new Error("Service unavailable"), {
      response: { status: 503 },
    });
    const operation = vi.fn().mockRejectedValue(failure);
    const onGiveUp = vi.fn();
    const delays: number[] = [];

    await expect(
      retryStellarSubmission(operation, {
        maxRetries: 2,
        baseDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms);
        },
        onGiveUp,
      })
    ).rejects.toBe(failure);

    expect(operation).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([10, 20]);
    expect(onGiveUp).toHaveBeenCalledWith(failure, 3);
  });

  it("does not retry while offline", async () => {
    const operation = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const sleep = vi.fn(async () => undefined);

    await expect(
      retryStellarSubmission(operation, {
        maxRetries: 3,
        sleep,
        isOnline: () => false,
      })
    ).rejects.toThrow("Failed to fetch");
    expect(operation).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("submitSignedXdr retry and Horizon error feedback (#799)", () => {
  function mockResponse(status: number, body: unknown): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
      body: undefined,
    } as unknown as Response;
  }

  it("retries a transient Horizon 503 on the same signed envelope", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(503, { detail: "Service unavailable" }))
      .mockResolvedValueOnce(mockResponse(200, { hash: "tx-hash-123" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitSignedXdr("signed-xdr", {
        maxRetries: 2,
        baseDelayMs: 1,
        sleep: async () => undefined,
      })
    ).resolves.toBe("tx-hash-123");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry Horizon 400 rejections and preserves result codes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockResponse(400, {
        detail: "Transaction failed",
        extras: {
          result_codes: {
            transaction: "tx_insufficient_fee",
            operations: [],
          },
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await submitSignedXdr("signed-xdr", {
      maxRetries: 2,
      baseDelayMs: 1,
      sleep: async () => undefined,
    }).catch((caught: unknown) => caught);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(parseStellarError(error)).toMatchObject({
      category: "insufficient_fee",
      rawCode: "tx_insufficient_fee",
    });
  });
});

