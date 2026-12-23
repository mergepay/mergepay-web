// @ts-ignore
import { Asset, Server } from "@stellar/stellar-sdk";

/**
 * Configuration for Stellar network matching the application's environment.
 */
export function getStellarNetwork(): string {
  return (process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet").trim().toLowerCase();
}

export function getHorizonUrl(): string {
  const net = getStellarNetwork();
  return net === "public" || net === "mainnet" || net === "pubnet"
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org";
}

export function getHorizonServer(): Server {
  return new Server(getHorizonUrl());
}

export interface StellarAssetMetadata {
  assetCode: string;
  assetIssuer: string | null;
  network: string;
  isNative: boolean;
  exists: boolean;
}

/**
 * Pure async fetcher for Stellar asset and trustline metadata from Horizon.
 * Usable outside React; testable with a mocked stellar-sdk / Horizon server response.
 */
export async function fetchStellarAssetMetadata(
  assetCode: string,
  issuer?: string | null,
  serverProvider: () => Server = getHorizonServer
): Promise<StellarAssetMetadata> {
  const code = (assetCode || "XLM").trim().toUpperCase();
  const network = getStellarNetwork();
  const isNative = code === "XLM" || !issuer;

  if (isNative) {
    return {
      assetCode: "XLM",
      assetIssuer: null,
      network,
      isNative: true,
      exists: true,
    };
  }

  const trimmedIssuer = (issuer ?? "").trim();
  if (!trimmedIssuer) {
    throw new Error("Non-native asset requires a valid issuer public key");
  }

  const server = serverProvider();
  // Check asset existence on Horizon via assets endpoint
  const assetResp = await server
    .assets()
    .forCode(code)
    .forIssuer(trimmedIssuer)
    .call();

  const exists = assetResp.records && assetResp.records.length > 0;

  return {
    assetCode: code,
    assetIssuer: trimmedIssuer,
    network,
    isNative: false,
    exists,
  };
}
