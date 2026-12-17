"use client";

import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { handleApiError } from "@/lib/errorHandler";
import { applyOptimisticSettlement } from "@/lib/optimistic";
import type {
  BalancesResponse,
  CreateSettlementRequest,
  SettlementIntentResponse,
} from "@/lib/types";

type QuerySnapshot = ReadonlyArray<readonly [QueryKey, unknown]>;

function restoreSnapshots(qc: QueryClient, snapshot: QuerySnapshot | undefined): void {
  if (!snapshot) return;
  for (const [queryKey, queryData] of snapshot) {
    qc.setQueryData(queryKey, queryData);
  }
}

export interface SettleGroupMutationVariables {
  groupId: string;
  request: CreateSettlementRequest;
}

/**
 * React Query mutation for group expense settlements with optimistic UI updates,
 * automatic rollback on error, and sonner toast feedback.
 */
export function useSettleGroupMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation<SettlementIntentResponse, unknown, SettleGroupMutationVariables, { snapshot: QuerySnapshot }>(
    {
      mutationFn: async ({ request }) => {
        return await api.createSettlement(groupId, request);
      },
      onMutate: async ({ request }: SettleGroupMutationVariables) => {
        const balanceKey = qk.balances(groupId);
        await queryClient.cancelQueries({ queryKey: balanceKey });

        const snapshot: QuerySnapshot = queryClient.getQueriesData({
          queryKey: qk.group(groupId),
        });

        toast.loading("Processing settlement on Stellar...", { id: "settlement-progress" });

        queryClient.setQueryData<BalancesResponse>(balanceKey, (oldBalances) => {
          if (!oldBalances) return oldBalances;
          return applyOptimisticSettlement(oldBalances, { ...request, fromUserId: "user-alice" });
        });

        return { snapshot };
      },
      onError: (error, _variables, context) => {
        restoreSnapshots(queryClient, context?.snapshot);
        const appErr = handleApiError(error, "Settlement failed", { silent: true });
        toast.error(`Settlement failed: ${typeof appErr === "string" ? appErr : "Unknown error"}`, { id: "settlement-progress" });
      },
      onSuccess: () => {
        toast.success("Settlement confirmed successfully!", { id: "settlement-progress" });
      },
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: qk.balances(groupId) });
        queryClient.invalidateQueries({ queryKey: qk.expenses(groupId) });
        queryClient.invalidateQueries({ queryKey: qk.activity(groupId) });
      },
    }
  );
}
