"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { toast } from "sonner";

export function useSettleGroup(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (settlementData: { targetUserId?: string; amount?: string }) => {
      return api.settleGroup(groupId, settlementData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["balances", groupId] });
      queryClient.invalidateQueries({ queryKey: ["expenses", groupId] });
      queryClient.invalidateQueries({ queryKey: ["groups", groupId] });
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      toast.success("Settlement recorded and balances updated successfully");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to process settlement transaction");
    },
  });
}
