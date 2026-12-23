"use client";

import { useQuery } from "@tanstack/react-query";
import {
  fetchStellarAssetMetadata,
  getStellarNetwork,
  type StellarAssetMetadata,
} from "@/lib/stellar/horizon";

export function useStellarAsset(assetCode: string, issuer?: string | null) {
  const network = getStellarNetwork();
  const code = (assetCode || "XLM").trim().toUpperCase();
  const trimmedIssuer = issuer ? issuer.trim() : null;

  return useQuery<StellarAssetMetadata>({
    queryKey: ["stellarAsset", network, code, trimmedIssuer ?? "native"],
    queryFn: () => fetchStellarAssetMetadata(code, trimmedIssuer),
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 2,
  });
}
