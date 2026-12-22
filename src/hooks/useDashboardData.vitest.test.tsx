import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { api } from "@/lib/api";
import { getWalletAssets } from "@/lib/stellar";
import { useAuth } from "@/lib/auth-store";
import { useWalletStore } from "@/lib/wallet-store";
import { useDashboardData } from "./useDashboardData";
import { useWalletAssetBalances } from "./useWalletAssetBalances";
import type { GroupsResponse, TrustlineAsset } from "@/lib/types";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, listGroups: vi.fn() } };
});

vi.mock("@/lib/stellar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stellar")>();
  return { ...actual, getWalletAssets: vi.fn() };
});

const WALLET = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const GROUPS = { groups: [{ id: "g1", name: "Trip" }] } as unknown as GroupsResponse;
const ASSETS = [{ code: "XLM", balance: "12.5" }] as unknown as TrustlineAsset[];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryWrapper";
  return Wrapper;
}

describe("useDashboardData (#800)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.setState({ token: "session-token" } as never);
    useWalletStore.setState({ publicKey: WALLET } as never);
  });
  afterEach(() => {
    useAuth.setState({ token: null } as never);
    useWalletStore.setState({ publicKey: null } as never);
  });

  it("starts the groups and balances requests together, before either answers", async () => {
    const groups = deferred<GroupsResponse>();
    const balances = deferred<TrustlineAsset[]>();
    vi.mocked(api.listGroups).mockReturnValue(groups.promise);
    vi.mocked(getWalletAssets).mockReturnValue(balances.promise);

    const { result } = renderHook(() => useDashboardData(), { wrapper: wrapper() });

    // Both are in flight with neither resolved: no request waits on another.
    await waitFor(() => {
      expect(api.listGroups).toHaveBeenCalledTimes(1);
      expect(getWalletAssets).toHaveBeenCalledTimes(1);
    });
    expect(getWalletAssets).toHaveBeenCalledWith(WALLET);
    expect(result.current.groups.isLoading).toBe(true);
    expect(result.current.balances.isLoading).toBe(true);

    // Answers in either order fill in their own section.
    await act(async () => balances.resolve(ASSETS));
    await waitFor(() => expect(result.current.balances.data).toEqual(ASSETS));
    expect(result.current.groups.isLoading).toBe(true);
    await act(async () => groups.resolve(GROUPS));
    await waitFor(() => expect(result.current.groups.data).toEqual(GROUPS.groups));
    expect(result.current.failedSections).toEqual([]);
  });

  it("keeps the groups when the balances fail, and retries only the balances", async () => {
    vi.mocked(api.listGroups).mockResolvedValue(GROUPS);
    vi.mocked(getWalletAssets).mockRejectedValueOnce(new Error("Horizon unavailable")).mockResolvedValue(ASSETS);

    const { result } = renderHook(() => useDashboardData(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.failedSections).toEqual(["balances"]));
    expect(result.current.groups.data).toEqual(GROUPS.groups);
    expect(result.current.groups.error).toBeNull();
    expect(result.current.balances.error).toBeInstanceOf(Error);

    await act(async () => {
      await result.current.retryFailed();
    });
    await waitFor(() => expect(result.current.balances.data).toEqual(ASSETS));
    expect(result.current.failedSections).toEqual([]);
    expect(api.listGroups).toHaveBeenCalledTimes(1);
    expect(getWalletAssets).toHaveBeenCalledTimes(2);
  });

  it("keeps the balances when the groups fail", async () => {
    vi.mocked(api.listGroups).mockRejectedValue(new Error("API down"));
    vi.mocked(getWalletAssets).mockResolvedValue(ASSETS);

    const { result } = renderHook(() => useDashboardData(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.failedSections).toEqual(["groups"]));
    expect(result.current.balances.data).toEqual(ASSETS);
    expect(result.current.groups.data).toBeUndefined();
  });

  it("loads the groups and requests no balances when no wallet is connected", async () => {
    useWalletStore.setState({ publicKey: null } as never);
    vi.mocked(api.listGroups).mockResolvedValue(GROUPS);

    const { result } = renderHook(() => useDashboardData(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.groups.data).toEqual(GROUPS.groups));
    expect(getWalletAssets).not.toHaveBeenCalled();
    expect(result.current.balances.isLoading).toBe(false);
    expect(result.current.failedSections).toEqual([]);
  });

  it("shares one balances request with the treasury card's own hook", async () => {
    vi.mocked(api.listGroups).mockResolvedValue(GROUPS);
    vi.mocked(getWalletAssets).mockResolvedValue(ASSETS);

    const { result } = renderHook(
      () => ({ dashboard: useDashboardData(), card: useWalletAssetBalances(WALLET) }),
      { wrapper: wrapper() }
    );
    await waitFor(() => expect(result.current.card.assets).toEqual(ASSETS));
    expect(result.current.dashboard.balances.data).toEqual(ASSETS);
    expect(getWalletAssets).toHaveBeenCalledTimes(1);
  });
});
