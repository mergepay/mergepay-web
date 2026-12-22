"use client";

/**
 * Live multi-asset balances + trustline state for the connected wallet (#344).
 *
 * `getWalletAssets` reads the account's Horizon balances and derives, for
 * every configured settlement asset (XLM + the stable asset), the balance and
 * whether an active trustline exists. React Query carries that snapshot so the
 * treasury widget refetches on focus instead of hammering Horizon, and a
 * trustline that is added elsewhere in the app can invalidate this key.
 *
 * The hook never throws to the caller: a Horizon outage surfaces as
 * `isError` and the widget renders its fallback, which matches how
 * `getWalletAssets` degrades to an empty list for an unreadable account.
 */

import { queryOptions, useQuery } from "@tanstack/react-query";
import { getWalletAssets } from "@/lib/stellar";
import type { TrustlineAsset } from "@/lib/types";
import { queryRetry, queryRetryDelay } from "@/lib/queryClient";

export const WALLET_ASSET_BALANCES_QUERY_KEY = "wallet-asset-balances";

/** Cache-window for balance snapshots, in ms. */
export const WALLET_ASSET_BALANCES_STALE_TIME_MS = 30_000;

/**
 * The balances query, shared by this hook and the dashboard's parallel loader
 * (`useDashboardData`, #800), so both observe one cache entry with the same
 * options instead of fetching the same account twice.
 */
export function walletAssetBalancesQueryOptions(publicKey: string | null | undefined) {
  return queryOptions<TrustlineAsset[], Error>({
    queryKey: [WALLET_ASSET_BALANCES_QUERY_KEY, publicKey],
    queryFn: () => getWalletAssets(publicKey as string),
    enabled: Boolean(publicKey),
    staleTime: WALLET_ASSET_BALANCES_STALE_TIME_MS,
    retry: queryRetry,
    retryDelay: queryRetryDelay,
  });
}

export function useWalletAssetBalances(publicKey: string | null | undefined) {
  const query = useQuery(walletAssetBalancesQueryOptions(publicKey));

  return {
    /** One row per configured asset, or `undefined` while the first fetch runs. */
    assets: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
