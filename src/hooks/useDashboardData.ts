"use client";

/**
 * The dashboard's data, loaded in parallel (#800).
 *
 * The dashboard needs the user's groups (Mergepay API) and the connected
 * wallet's balances (Horizon). Each used to be requested by the component
 * that shows it, and the balances only once `useWalletStatus` had finished
 * probing Freighter for the granted address. That is a waterfall: the
 * balance request waited on a wallet round trip before it could start,
 * and the treasury card shifted the layout when it finally filled in.
 *
 * `useQueries` starts both requests in the same render. Balances are keyed by
 * the wallet address the wallet store already holds (persisted, so known on
 * the first render) rather than the probed one, so the request does not wait
 * on Freighter. The query options are the same ones `useGroups` and
 * `useWalletAssetBalances` use, so the treasury card and the group list
 * observe these exact cache entries instead of fetching again.
 *
 * Each section keeps its own loading and error state. A balance failure never
 * hides the groups, and a groups failure never hides the balances.
 */

import { useQueries } from "@tanstack/react-query";
import { groupsQueryOptions, useHasSession } from "@/lib/queries";
import { walletAssetBalancesQueryOptions } from "@/hooks/useWalletAssetBalances";
import { useWalletStore } from "@/lib/wallet-store";
import type { GroupsResponse, TrustlineAsset } from "@/lib/types";

export type DashboardSection = "groups" | "balances";

export interface DashboardSectionState<T> {
  data: T | undefined;
  /** True only while the first fetch for this section is in flight. */
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
}

export interface DashboardData {
  groups: DashboardSectionState<GroupsResponse["groups"]>;
  /** Undefined data and no loading when no wallet is connected: nothing to load. */
  balances: DashboardSectionState<TrustlineAsset[]>;
  /** Sections whose last fetch failed, so the page can degrade per section. */
  failedSections: DashboardSection[];
  /** Refetch only the sections that failed. */
  retryFailed: () => Promise<void>;
}

export function useDashboardData(): DashboardData {
  const hasSession = useHasSession();
  const publicKey = useWalletStore((s) => s.publicKey);

  return useQueries({
    queries: [groupsQueryOptions(hasSession), walletAssetBalancesQueryOptions(publicKey)],
    combine: ([groups, balances]) => {
      const failedSections: DashboardSection[] = [];
      if (groups.isError) failedSections.push("groups");
      if (balances.isError) failedSections.push("balances");
      return {
        groups: {
          data: groups.data?.groups,
          isLoading: groups.isLoading,
          error: groups.error,
          refetch: groups.refetch,
        },
        balances: {
          data: balances.data,
          isLoading: balances.isLoading,
          error: balances.error,
          refetch: balances.refetch,
        },
        failedSections,
        retryFailed: async () => {
          await Promise.all([
            groups.isError ? groups.refetch() : undefined,
            balances.isError ? balances.refetch() : undefined,
          ]);
        },
      };
    },
  });
}
