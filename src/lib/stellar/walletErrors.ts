import type {
  StellarNetwork,
  WalletConnectionError,
  WalletConnectionErrorCode,
} from "../types";
import {
  describeNetwork,
  NETWORK_LABELS,
  NETWORK_PASSPHRASES,
  networkFromPassphrase,
} from "../constants";
import { normalizeNetwork } from "../explorer";

export const FREIGHTER_INSTALL_URL = "https://freighter.app";

/** Optional observations used to make a wallet failure actionable. */
export interface WalletErrorContext {
  expectedNetwork?: StellarNetwork | string;
  expectedNetworkPassphrase?: string;
  walletNetwork?: string | null;
  walletNetworkPassphrase?: string | null;
}

const UNLOCK_ACTION = {
  action: "unlock",
  actionLabel: "Unlock Freighter",
  recoverable: true,
} as const;

const RETRY_ACTION = {
  action: "retry",
  actionLabel: "Try again",
  recoverable: true,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

interface ErrorDetails {
  name: string;
  code: string;
  message: string;
  walletNetwork: string | null;
  walletNetworkPassphrase: string | null;
  expectedNetwork: string | null;
  expectedNetworkPassphrase: string | null;
}

function readDetails(error: unknown, context: WalletErrorContext): ErrorDetails {
  const details: ErrorDetails = {
    name: "",
    code: "",
    message: "",
    walletNetwork: context.walletNetwork ?? null,
    walletNetworkPassphrase: context.walletNetworkPassphrase ?? null,
    expectedNetwork: context.expectedNetwork ?? null,
    expectedNetworkPassphrase: context.expectedNetworkPassphrase ?? null,
  };

  if (typeof error === "string") {
    details.message = error;
    return details;
  }
  if (!isRecord(error)) return details;

  const read = (value: unknown) => {
    if (!isRecord(value)) return null;
    return value;
  };
  const root = read(error);
  if (!root) return details;

  if (typeof root.name === "string") details.name = root.name;
  if (typeof root.code === "string") details.code = root.code;
  if (typeof root.message === "string") details.message = root.message;

  const nested = read(root.error);
  const cause = read(root.cause);
  for (const candidate of [nested, cause]) {
    if (!candidate) continue;
    if (
      typeof candidate.name === "string" &&
      (!details.name || details.name === "Error")
    ) {
      details.name = candidate.name;
    }
    if (!details.code && typeof candidate.code === "string") {
      details.code = candidate.code;
    }
    if (!details.message && typeof candidate.message === "string") {
      details.message = candidate.message;
    }
  }
  if (!details.message && typeof root.error === "string") {
    details.message = root.error;
  }

  if (typeof root.walletNetwork === "string") {
    details.walletNetwork = root.walletNetwork;
  }
  if (typeof root.expectedNetwork === "string") {
    details.expectedNetwork = root.expectedNetwork;
  }
  if (typeof root.network === "string") {
    details.walletNetwork = details.walletNetwork ?? root.network;
  }
  if (typeof root.networkPassphrase === "string") {
    details.walletNetworkPassphrase =
      details.walletNetworkPassphrase ?? root.networkPassphrase;
  }

  return details;
}

function resolveExpectedNetwork(details: ErrorDetails): StellarNetwork {
  const passphrase =
    details.expectedNetworkPassphrase ??
    (details.expectedNetwork && networkFromPassphrase(details.expectedNetwork)) ??
    undefined;
  const fromPassphrase = networkFromPassphrase(passphrase);
  if (fromPassphrase) return fromPassphrase;

  const label = details.expectedNetwork?.trim().toLowerCase();
  if (label?.includes("test")) return "testnet";
  if (label?.includes("mainnet") || label?.includes("public")) return "public";

  return normalizeNetwork(
    details.expectedNetwork ?? process.env.NEXT_PUBLIC_STELLAR_NETWORK
  );
}

function matchesNetwork(value: string, expected: StellarNetwork): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return false;
  if (networkFromPassphrase(value) === expected) return true;
  if (normalized === expected) return true;
  if (expected === "testnet") {
    return (
      normalized === "test" ||
      normalized.includes("testnet") ||
      normalized.includes("test sdf network")
    );
  }
  return (
    normalized === "mainnet" ||
    normalized === "pubnet" ||
    normalized.includes("public") ||
    normalized.includes("mainnet") ||
    normalized.includes("public global stellar network")
  );
}

function walletNetworkLabel(details: ErrorDetails): string {
  if (details.walletNetworkPassphrase) {
    return describeNetwork(
      details.walletNetworkPassphrase,
      details.walletNetwork
    );
  }
  const name = details.walletNetwork?.trim();
  if (!name) return "a different network";
  const normalized = name.toLowerCase();
  if (
    normalized === "testnet" ||
    normalized === "test" ||
    normalized.includes("test sdf network")
  ) {
    return NETWORK_LABELS.testnet;
  }
  if (
    normalized === "public" ||
    normalized === "mainnet" ||
    normalized === "pubnet" ||
    normalized.includes("public global stellar network")
  ) {
    return NETWORK_LABELS.public;
  }
  return name;
}

function hasNetworkMismatch(details: ErrorDetails, expected: StellarNetwork): boolean {
  const code = details.code.toLowerCase();
  const name = details.name.toLowerCase();
  if (
    code === "network_mismatch" ||
    code === "wrong_network" ||
    name.includes("networkmismatch")
  ) {
    return true;
  }

  if (details.walletNetworkPassphrase) {
    return (
      details.walletNetworkPassphrase.trim() !==
      NETWORK_PASSPHRASES[expected]
    );
  }
  if (details.walletNetwork) {
    return !matchesNetwork(details.walletNetwork, expected);
  }

  return /network mismatch|wrong network|different (stellar )?network|switch (the )?(wallet )?network|switch it to|wallet is on .*expects/i.test(
    details.message
  );
}

function baseError(
  code: WalletConnectionErrorCode,
  message: string,
  extra: Partial<WalletConnectionError> = {}
): WalletConnectionError {
  return { code, message, ...extra };
}

/**
 * Normalize any Freighter / wallet error into a stable code with actionable,
 * user-safe recovery guidance. Raw provider errors are never returned.
 */
export function mapWalletConnectionError(
  error: unknown,
  context: WalletErrorContext = {}
): WalletConnectionError {
  const details = readDetails(error, context);
  const expected = resolveExpectedNetwork(details);
  const expectedLabel = NETWORK_LABELS[expected];
  const code = details.code.toLowerCase();
  const name = details.name.toLowerCase();
  const message = details.message;

  if (
    name === "notfounderror" ||
    name === "walletnotinstallederror" ||
    code === "not_installed" ||
    code === "wallet_not_installed" ||
    code === "not_found" ||
    /not[\s_-]?installed|not detected|extension (is )?(missing|not found)|no freighter|freighter (extension )?(not found|is missing)|install freighter/i.test(
      message
    ) ||
    (/\bnot found\b/i.test(message) && !/account/i.test(message))
  ) {
    return baseError(
      "not_installed",
      "Freighter extension not found. Install Freighter to connect your wallet.",
      {
        guidance:
          "Install the Freighter browser extension, then try connecting again.",
        action: "install",
        actionLabel: "Install Freighter",
        recoverable: false,
        installUrl: FREIGHTER_INSTALL_URL,
      }
    );
  }

  if (
    name === "walletlockederror" ||
    code === "locked" ||
    code === "wallet_locked" ||
    /wallet is locked|freighter is locked|extension is locked|please unlock|unlock (your )?(freighter|wallet)|unlock to continue/i.test(
      message
    )
  ) {
    return baseError(
      "locked",
      "Your Freighter wallet is locked. Unlock it to continue.",
      {
        guidance: "Unlock Freighter in the extension, then try again.",
        ...UNLOCK_ACTION,
      }
    );
  }

  if (
    name === "userrejectederror" ||
    code === "user_rejected" ||
    code === "user_declined" ||
    code === "user_cancelled" ||
    code === "user_canceled" ||
    code === "rejected" ||
    code === "declined" ||
    /user (denied|declined|cancelled|canceled|rejected)|request was rejected|user closed (the )?popup|cancelled? by user|permission (denied|declined)|access (denied|declined)|user (cancelled|canceled) the request|declined by user|request (was )?declined/i.test(
      message
    )
  ) {
    return baseError(
      "user_rejected",
      "You cancelled the Freighter connection request.",
      {
        guidance: "Try again and approve access in Freighter when prompted.",
        ...RETRY_ACTION,
      }
    );
  }

  if (hasNetworkMismatch(details, expected)) {
    const wallet = walletNetworkLabel(details);
    return baseError(
      "network_mismatch",
      `Your wallet is on ${wallet}, but this app expects ${expectedLabel}.`,
      {
        guidance: `Open Freighter, switch the network to ${expectedLabel}, then try again.`,
        action: "switch_network",
        actionLabel: "Switch network",
        recoverable: true,
        walletNetwork: wallet,
        expectedNetwork: expectedLabel,
      }
    );
  }

  if (
    name === "timeouterror" ||
    (name === "walletnetworkerror" && /timed? out|timeout/i.test(message)) ||
    code === "timeout" ||
    code === "timed_out" ||
    code === "etimedout" ||
    /timed? ?out|timeout|took too long|request aborted/i.test(message)
  ) {
    return baseError(
      "timeout",
      "The Freighter request timed out.",
      {
        guidance:
          "Check that Freighter is unlocked and responsive, then try again.",
        ...RETRY_ACTION,
      }
    );
  }

  if (
    name === "walletdisconnectederror" ||
    code === "disconnected" ||
    code === "not_connected" ||
    /(wallet )?not connected|no account selected|account changed|disconnected|not authorized|no active account|account not found/i.test(
      message
    )
  ) {
    return baseError(
      "disconnected",
      "Your Freighter wallet is not connected.",
      {
        guidance: "Reconnect Freighter and try again.",
        ...RETRY_ACTION,
      }
    );
  }

  if (
    name === "walletnetworkerror" ||
    code === "network" ||
    code === "network_error" ||
    /network error|network failure|invalid network passphrase|passphrase|couldn't reach|failed to fetch|fetch failed|connection (refused|failed|timeout)|unreachable|socket hang up/i.test(
      message
    )
  ) {
    return baseError(
      "network",
      "Couldn't reach Freighter.",
      {
        guidance:
          "Check your connection and the Freighter extension, then try again.",
        ...RETRY_ACTION,
      }
    );
  }

  return baseError(
    "unknown",
    "Something went wrong while connecting to Freighter.",
    {
      guidance: "Try connecting again. If the problem persists, reload the page.",
      ...RETRY_ACTION,
    }
  );
}

export const getWalletErrorGuidance = mapWalletConnectionError;
export const classifyWalletError = mapWalletConnectionError;
export const mapWalletError = mapWalletConnectionError;
