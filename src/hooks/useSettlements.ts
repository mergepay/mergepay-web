import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { toast } from "sonner";
import type { CreateSettlementRequest, ConfirmSettlementRequest } from "../lib/types";

export function useSettlement(id: string) {
  return useQuery({
    queryKey: ["settlements", id],
    queryFn: () => api.getSettlement(id),
    enabled: Boolean(id),
  });
}

export function useCreateSettlement(groupId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateSettlementRequest) => api.createSettlement(groupId, data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["groups", groupId, "balances"] });
      queryClient.invalidateQueries({ queryKey: ["groups", groupId, "expenses"] });
      queryClient.invalidateQueries({ queryKey: ["settlements", res.settlement?.id] });
      toast.success("Settlement intent created successfully");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create settlement");
    },
  });
}

export function useConfirmSettlement(groupId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ settlementId, data }: { settlementId: string; data: ConfirmSettlementRequest }) =>
      api.confirmSettlement(settlementId, data),
    onSuccess: (res, variables) => {
      queryClient.invalidateQueries({ queryKey: ["settlements", variables.settlementId] });
      if (groupId) {
        queryClient.invalidateQueries({ queryKey: ["groups", groupId, "balances"] });
        queryClient.invalidateQueries({ queryKey: ["groups", groupId, "ledger"] });
      }
      toast.success("Settlement confirmed successfully");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to confirm settlement");
    },
  });
}
