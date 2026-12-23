"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import type { Settlement } from "@/lib/types";

export function useSettlements(groupId: string) {
  return useQuery({
    queryKey: ["groups", groupId, "settlements"],
    queryFn: () => apiFetch<Settlement[]>(`/groups/${groupId}/settlements`),
    enabled: Boolean(groupId),
  });
}
