import { Horizon } from "@stellar/stellar-sdk";
import { HORIZON_URL, STELLAR_NETWORK } from "@/lib/constants";

/** Network this build targets; part of every asset-metadata query key. */
export function getStellarNetwork(): string {
  return STELLAR_NETWORK;
}

/** The slice of the Horizon server this module needs (the SDK typings are shimmed in src/types). */
export interface HorizonAssetsReader {
  assets(): {
    forCode(code: string): {
      forIssuer(issuer: string): { call(): Promise<{ records: unknown[] }> };
    };
  };
}

export function getHorizonServer(): HorizonAssetsReader {
  return new Horizon.Server(HORIZON_URL) as unknown as HorizonAssetsReader;
}

export interface StellarAssetMetadata {
  assetCode: string;
  assetIssuer: string | null;
  network: string;
  isNative: boolean;
  exists: boolean;
}

/**
 * Pure async fetcher for Stellar asset metadata from Horizon (usable outside
 * React). Native XLM is answered without a network call. Failures reject so
 * react-query never caches them as an empty result.
 */
export async function fetchStellarAssetMetadata(
  assetCode: string,
  issuer?: string | null,
  serverProvider: () => HorizonAssetsReader = getHorizonServer
): Promise<StellarAssetMetadata> {
  const code = (assetCode || "XLM").trim().toUpperCase();
  const network = getStellarNetwork();

  if (code === "XLM" || !issuer?.trim()) {
    return { assetCode: "XLM", assetIssuer: null, network, isNative: true, exists: true };
  }

  const trimmedIssuer = issuer.trim();
  const response = await serverProvider()
    .assets()
    .forCode(code)
    .forIssuer(trimmedIssuer)
    .call();

  return {
    assetCode: code,
    assetIssuer: trimmedIssuer,
    network,
    isNative: false,
    exists: response.records.length > 0,
  };
}
