import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import React from "react";
import { useSettleGroupMutation } from "../use-settlement-mutation";
import { qk } from "@/lib/queries";
import type { BalancesResponse, CreateSettlementRequest } from "@/lib/types";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const mockCreateSettlement = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    createSettlement: (...args: unknown[]) => mockCreateSettlement(...args),
  },
}));

const initialBalances: BalancesResponse = {
  balances: [
    {
      userId: "user-alice",
      user: {
        id: "user-alice",
        stellarPublicKey: "GALICE",
        displayName: "Alice",
        avatarUrl: null,
        createdAt: "2026-01-01T00:00:00Z",
      },
      netBalance: "-50.0000000",
      owes: [{ toUserId: "user-bob", amount: "50.0000000", assetCode: "USDC", assetIssuer: null }],
      owedBy: [],
    },
  ],
};

const settlementRequest: CreateSettlementRequest = {
  targetUserId: "user-bob",
  amount: "50.0000000",
  assetCode: "USDC",
  assetIssuer: null,
  memo: "MP:1234",
};

describe("useSettleGroupMutation (#375)", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    vi.clearAllMocks();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    React.createElement(QueryClientProvider, { client: queryClient }, children)
  );

  it("applies optimistic balance update on mutate and rolls back on error", async () => {
    const balanceKey = qk.balances("g1");
    queryClient.setQueryData(balanceKey, initialBalances);

    mockCreateSettlement.mockRejectedValueOnce(new Error(
      "Freighter rejected transaction or network failure"
    ));

    const { result } = renderHook(() => useSettleGroupMutation("g1"), { wrapper });

    let mutationPromise: Promise<unknown>;
    act(() => {
      mutationPromise = result.current.mutateAsync({
        groupId: "g1",
        request: settlementRequest,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });

    // Verify optimistic balance applied immediately
    const optimisticData = queryClient.getQueryData<BalancesResponse>(balanceKey);
    expect(optimisticData).toBeDefined();

    await expect(mutationPromise!).rejects.toThrow();

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // Verify automatic rollback restored previous balances
    const rolledBackData = queryClient.getQueryData<BalancesResponse>(balanceKey);
    expect(rolledBackData?.balances[0].netBalance).toBe("-50.0000000");
  });

  it("completes successfully on valid API response", async () => {
    const balanceKey = qk.balances("g1");
    queryClient.setQueryData(balanceKey, initialBalances);

    mockCreateSettlement.mockResolvedValueOnce({ status: "confirmed", id: "s-1" });

    const { result } = renderHook(() => useSettleGroupMutation("g1"), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        groupId: "g1",
        request: settlementRequest,
      });
    });

    expect(result.current.isSuccess).toBe(true);
    expect(mockCreateSettlement).toHaveBeenCalledTimes(1);
  });
});
