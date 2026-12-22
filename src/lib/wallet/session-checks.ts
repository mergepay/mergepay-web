import { isConnected, getNetwork } from "@stellar/freighter-api";
import { NETWORK_PASSPHRASE } from "../constants";

export type SessionCheckResult =
  | { status: "ok" }
  | { status: "no-wallet" }
  | { status: "not-allowed" }
  | {
      status: "network-mismatch";
      walletNetwork: string;
      expectedNetwork: string;
    };

export async function runSessionChecks(): Promise<SessionCheckResult> {
  const installed = await isConnected();
  if (!installed) {
    return { status: "no-wallet" };
  }

  const walletNetwork = await getNetwork();
  if (!walletNetwork) {
    return {
      status: "not-allowed",
    };
  }

  if (walletNetwork !== NETWORK_PASSPHRASE) {
    const walletName =
      walletNetwork === "Test SDF Network ; September 2015"
        ? "testnet"
        : walletNetwork;
    const expectedName =
      NETWORK_PASSPHRASE === "Test SDF Network ; September 2015"
        ? "testnet"
        : "publicnet";
    return {
      status: "network-mismatch",
      walletNetwork: walletName,
      expectedNetwork: expectedName,
    };
  }

  return { status: "ok" };
}