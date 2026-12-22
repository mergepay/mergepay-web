import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/errorHandler";
import {
  useBulkSettle,
  useConfirmSettlement,
  useCreateSettlement,
  useSettleExpense,
} from "@/lib/queries";
import { useSettleBalanceMutation } from "@/hooks/useExpenseMutations";
import { useSettleBalance } from "@/hooks/useExpenses";
import { SETTLEMENT_FAILURE_TOAST_ID } from "@/lib/settlementToasts";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      me: vi.fn().mockResolvedValue(undefined),
      settleExpense: vi.fn(),
      bulkSettleExpenses: vi.fn(),
      createSettlement: vi.fn(),
      confirmSettlement: vi.fn(),
    },
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryWrapper";
  return Wrapper;
}

/** The failures each mutation must tell apart, and the toast each one gets. */
const FAILURES = [
  {
    name: "declined in the wallet",
    error: () => Object.assign(new Error("User declined access"), { code: "user_rejected" }),
    level: "warning" as const,
    title: "Signature declined",
    description: /declined the transaction in Freighter/,
  },
  {
    name: "network failure",
    error: () => new ApiRequestError(0, "network_error", "Network error. Please check your connection."),
    level: "error" as const,
    title: "Network error",
    description: /check your connection/i,
  },
  {
    name: "API error with a message",
    error: () => new ApiRequestError(400, "insufficient_balance", "Your balance is too low for this settlement."),
    level: "error" as const,
    title: "Settlement failed",
    description: /^Your balance is too low for this settlement\.$/,
  },
  {
    name: "API error without a message",
    error: () => new ApiRequestError(400, "unknown", "Request failed (400)"),
    level: "error" as const,
    title: "Settlement failed",
    description: /^Something went wrong\. Please try again\.$/,
  },
];

// Named as a hook so the rules of hooks accept the wrapper calls inside it.
type Run = (error: unknown) => {
  useHook: () => { mutate: (vars: never) => void; isPending: boolean; isError: boolean };
  vars: unknown;
};

/** Each settlement mutation, wired to reject with the given error. */
const MUTATIONS: Record<string, Run> = {
  useSettleExpense: (error) => {
    vi.mocked(api.settleExpense).mockRejectedValue(error);
    return { useHook: () => useSettleExpense("g1") as never, vars: { expenseId: "e1" } };
  },
  useBulkSettle: (error) => {
    vi.mocked(api.bulkSettleExpenses).mockRejectedValue(error);
    return { useHook: () => useBulkSettle("g1") as never, vars: { expenseIds: ["e1", "e2"] } };
  },
  useCreateSettlement: (error) => {
    vi.mocked(api.createSettlement).mockRejectedValue(error);
    return { useHook: () => useCreateSettlement("g1") as never, vars: { toUserId: "u2", amount: "5", assetCode: "XLM" } };
  },
  useConfirmSettlement: (error) => {
    vi.mocked(api.confirmSettlement).mockRejectedValue(error);
    return { useHook: () => useConfirmSettlement("g1") as never, vars: { settlementId: "s1", data: { signedXdr: "AAAA" } } };
  },
  useSettleBalanceMutation: (error) => {
    vi.mocked(api.createSettlement).mockRejectedValue(error);
    return { useHook: () => useSettleBalanceMutation("g1") as never, vars: { toUserId: "u2", amount: "5", assetCode: "XLM" } };
  },
  useSettleBalance: (error) => {
    // This hook calls fetch directly; an ApiRequestError's status and message
    // are what the API would have answered with.
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (error instanceof ApiRequestError && error.status !== 0) {
        const body = /^Request failed/.test(error.message) ? "" : JSON.stringify({ error: error.message, code: error.code });
        return new Response(body, { status: error.status, headers: { "Content-Type": "application/json" } });
      }
      throw error instanceof ApiRequestError ? new TypeError("Failed to fetch") : error;
    }));
    return { useHook: () => useSettleBalance() as never, vars: { from: "u1", to: "u2", amount: 5 } };
  },
};

describe("settlement mutations surface every failure as a toast (#766)", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);

  beforeEach(() => {
    vi.clearAllMocks();
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });
  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
    vi.unstubAllGlobals();
  });

  for (const [hookName, run] of Object.entries(MUTATIONS)) {
    for (const failure of FAILURES) {
      // Confirming hands a signed payment to the API, so a dropped connection
      // there is ambiguous and covered by its own test below.
      if (hookName === "useConfirmSettlement" && failure.name === "network failure") continue;
      it(`${hookName}: ${failure.name}`, async () => {
        const { useHook, vars } = run(failure.error());
        const { result } = renderHook(useHook, { wrapper: wrapper() });

        // mutate(), not mutateAsync(): the fire-and-forget path is the one
        // that used to fail silently, and it must not leak a rejection.
        act(() => result.current.mutate(vars as never));
        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.isPending).toBe(false);

        const call = vi.mocked(toast[failure.level]).mock.calls.at(-1);
        expect(call, `${hookName} raised no ${failure.level} toast`).toBeDefined();
        expect(call?.[0]).toBe(failure.title);
        const options = call?.[1] as { id?: string; description?: string };
        expect(options.id).toBe(SETTLEMENT_FAILURE_TOAST_ID);
        expect(options.description).toMatch(failure.description);
        // One toast per failure: nothing else was raised alongside it.
        const other = failure.level === "warning" ? toast.error : toast.warning;
        expect(other).not.toHaveBeenCalled();

        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(unhandled).toEqual([]);
      });
    }
  }

  it("shows the loading state while a settlement mutation is in flight", async () => {
    let reject!: (e: unknown) => void;
    vi.mocked(api.createSettlement).mockReturnValue(new Promise((_, r) => { reject = r; }) as never);
    const { result } = renderHook(() => useCreateSettlement("g1"), { wrapper: wrapper() });

    act(() => result.current.mutate({ toUserId: "u2", amount: "5", assetCode: "XLM" } as never));
    await waitFor(() => expect(result.current.isPending).toBe(true));

    await act(async () => { reject(new ApiRequestError(500, "unknown", "Request failed (500)")); });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.isError).toBe(true);
  });

  for (const [name, error] of [
    ["a 5xx", new ApiRequestError(503, "unavailable", "Service unavailable")],
    ["a dropped connection", new ApiRequestError(0, "network_error", "Network error. Please check your connection.")],
  ] as const) {
    it(`leaves an ambiguous confirm failure (${name}) to the dialog, which checks Stellar first`, async () => {
      // After signing, the payment may still have reached Stellar; "failed"
      // would be wrong, so the hook stays quiet and the dialog owns the
      // message (#814).
      vi.mocked(api.confirmSettlement).mockRejectedValue(error);
      const { result } = renderHook(() => useConfirmSettlement("g1"), { wrapper: wrapper() });
      act(() => result.current.mutate({ settlementId: "s1", data: { signedXdr: "AAAA" } } as never));
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.warning).not.toHaveBeenCalled();
    });
  }

  it("keeps the existing success toasts unchanged", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const { result } = renderHook(() => useSettleBalance(), { wrapper: wrapper() });
    act(() => result.current.mutate({ from: "u1", to: "u2", amount: 5 }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(toast.success).toHaveBeenCalledWith("Settlement recorded successfully!");
  });
});
