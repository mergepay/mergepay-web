"use client";

/**
 * Wallet (Freighter) + SEP-10 helpers.
 *
 * Private keys never touch Mergepay. The API builds unsigned transaction
 * envelopes; the user's wallet signs them; the API submits and verifies.
 */

import type { ReactNode } from "react";
import {
  isConnected,
  requestAccess,
  getAddress,
  getNetworkDetails,
  signTransaction,
} from "@stellar/freighter-api";
import { api } from "./api";
import { Asset, Operation, TransactionBuilder, Account } from "@stellar/stellar-sdk";
import { useAuth } from "./auth-store";
import { tabStorage } from "./browser-storage";
import { useWalletStore } from "./wallet-store";
import { clearClientSession } from "./sessionMonitor";
import { telemetryErrorCode, track, type WalletLoginStage } from "./telemetry";
import { z } from "zod";
import {
  describeNetwork,
  EXPECTED_NETWORK_LABEL,
  HORIZON_URL,
  NETWORK_PASSPHRASE,
  SETTLEMENT_ASSETS,
} from "./constants";
import {
  calculateAssetBalances,
  fetchHorizonAccountBalances,
  type ConfiguredAsset,
  type TrustlineAsset,
} from "./trustline";
import type { User } from "./types";
import type { WalletBuildPhase } from "./walletSubmission";
import type { WalletProbe } from "./walletReadiness";
import type { WalletSnapshot } from "./walletSession";
import { fetchHorizon, fetchWithRetry } from "./fetchWithRetry";
import {
  FREIGHTER_INSTALL_URL,
  mapWalletConnectionError,
} from "./stellar/walletErrors";
import type { WalletConnectionError } from "./types";

export {
  FREIGHTER_INSTALL_URL,
  mapWalletConnectionError,
  getWalletErrorGuidance,
  classifyWalletError,
  mapWalletError,
} from "./stellar/walletErrors";
export type { WalletErrorContext } from "./stellar/walletErrors";
export const WALLET_CONNECTED_SESSION_KEY = "mergepay_wallet_connected";
export const WALLET_ADDRESS_SESSION_KEY = "mergepay_last_connected_wallet";

/**
 * Timeout wrapper for Freighter API promises.
 * Prevents requests from hanging indefinitely if the extension is locked/unresponsive.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 5000,
  errorMessage = "Freighter request timed out"
): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new WalletNetworkError(errorMessage));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function hasTrustline(publicKey: string, assetCode: string, issuer: string): Promise<boolean> {
  const response = await fetchHorizon(`${HORIZON_URL}/accounts/${encodeURIComponent(publicKey)}`);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error("Could not check the asset trustline");
  const account = (await response.json()) as { balances?: Array<{ asset_code?: string; asset_issuer?: string }> };
  return account.balances?.some((balance) => balance.asset_code === assetCode && balance.asset_issuer === issuer) ?? false;
}

/**
 * Live balances + trustline status for configured assets or a requested asset.
 *
 * Reads the account from Horizon (via the shared `trustline.ts` helpers)
 * and derives the current balance and trustline status for each configured
 * asset, or for the requested assets when provided. XLM is native and always
 * "has a trustline".
 *
 * Failures degrade to an empty balance list (never a throw) so the widget
 * can render "balance unavailable" without blocking the rest of the page.
 */
export async function getWalletAssets(
  publicKey: string,
  requiredAssets?: ConfiguredAsset[]
): Promise<TrustlineAsset[]> {
  if (!publicKey) return [];
  const balances = await fetchHorizonAccountBalances(publicKey);
  return calculateAssetBalances(balances, requiredAssets ?? SETTLEMENT_ASSETS);
}

export interface SubmitSignedXdrOptions {
  /** Retries after the initial attempt. Defaults to 2 (3 attempts in total). */
  maxRetries?: number;
  /** Delay before the first retry; doubles each time. */
  baseDelayMs?: number;
  /** Upper bound for a single backoff wait. */
  maxDelayMs?: number;
  /** Fraction of each delay to randomise. */
  jitter?: number;
  /** Inject a deterministic wait for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Whether the device is online. */
  isOnline?: () => boolean;
}

/**
 * Submit an already-signed transaction envelope to the configured network.
 *
 * Only the signed XDR crosses the wire — the private key never leaves the
 * wallet. Returns the on-chain transaction hash on success.
 *
 * Transient network failures, timeouts and Horizon 5xx/429 responses are
 * retried with bounded exponential backoff. Because the exact same signed
 * envelope is resubmitted (same sequence number and hash), a retry cannot
 * create a second payment; deterministic 4xx rejections are not retried.
 */
export async function submitSignedXdr(
  signedXdr: string,
  options: SubmitSignedXdrOptions = {}
): Promise<string> {
  const response = await fetchWithRetry(
    `${HORIZON_URL}/transactions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ tx: signedXdr }).toString(),
    },
    {
      retryUnsafeMethods: true,
      maxRetries: options.maxRetries ?? 2,
      baseDelayMs: options.baseDelayMs,
      maxDelayMs: options.maxDelayMs,
      jitter: options.jitter,
      sleep: options.sleep,
      isOnline: options.isOnline,
    }
  );
  if (!response.ok) {
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      data = undefined;
    }
    const record =
      typeof data === "object" && data !== null
        ? (data as Record<string, unknown>)
        : undefined;
    const detail =
      (typeof record?.detail === "string" && record.detail) ||
      (typeof record?.title === "string" && record.title) ||
      "The transaction could not be submitted to the network.";
    const error = new Error(detail) as Error & {
      status: number;
      response: { status: number; data?: unknown };
    };
    error.name = "StellarSubmissionError";
    error.status = response.status;
    error.response = { status: response.status, data };
    throw error;
  }
  const data = (await response.json()) as { hash?: string };
  if (!data.hash) {
    throw new Error("The network did not return a transaction hash.");
  }
  return data.hash;
}

/**
 * Full "add trustline" flow, driven by Freighter signatures:
 *
 *  1. build a `changeTrust` transaction for the configured network,
 *  2. sign it in Freighter (the only place the private key is used),
 *  3. submit the signed envelope to the configured Horizon endpoint.
 *
 * Throws a `WalletError` (with a stable code) when the user rejects the
 * signature or the wallet is locked/unavailable — callers should surface
 * `e.code` and `e.message` rather than the raw provider string.
 *
 * `onPhase` is optional and called *before* each leg, so a caller can show
 * which of the three the user is waiting on (#545). Callers that don't pass it
 * get exactly the behaviour they had before. It reports the legs this function
 * owns; the network confirmation that follows is the caller's own poll.
 */
export async function addTrustline(
  publicKey: string,
  assetCode: string,
  issuer: string,
  onPhase?: (phase: WalletBuildPhase) => void
): Promise<{ txHash: string }> {
  onPhase?.("preparing");
  const xdr = await prepareTrustlineXdr(publicKey, assetCode, issuer);
  onPhase?.("signing");
  const signedXdr = await signXdr(xdr, NETWORK_PASSPHRASE);
  onPhase?.("submitting");
  const txHash = await submitSignedXdr(signedXdr);
  return { txHash };
}

export function buildTrustlineXdr(publicKey: string, sequence: string, assetCode: string, issuer: string): string {
  const account = new Account(publicKey, sequence);
  return new TransactionBuilder(account, { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.changeTrust({ asset: new Asset(assetCode, issuer) }))
    .setTimeout(300)
    .build().toXDR();
}

export async function prepareTrustlineXdr(publicKey: string, assetCode: string, issuer: string): Promise<string> {
  const response = await fetchHorizon(`${HORIZON_URL}/accounts/${encodeURIComponent(publicKey)}`);
  if (!response.ok) throw new Error("Could not load the wallet sequence");
  const account = (await response.json()) as { sequence: string };
  return buildTrustlineXdr(publicKey, account.sequence, assetCode, issuer);
}

/**
 * Code representing a wallet-side failure mode. Codes are stable strings —
 * they are safe to log and to render after translation.
 */
export type WalletErrorCode =
  | "not_installed"
  | "locked"
  | "user_rejected"
  | "timeout"
  | "disconnected"
  | "network"
  | "network_mismatch"
  | "unknown";

export class WalletError extends Error {
  code: WalletErrorCode;
  constructor(message: string, code: WalletErrorCode = "unknown") {
    super(message);
    this.name = "WalletError";
    this.code = code;
  }
}

export class WalletNotInstalledError extends WalletError {
  constructor(
    message = "Stellar Freighter extension not found. Please install it from freighter.app."
  ) {
    super(message, "not_installed");
    this.name = "WalletNotInstalledError";
  }
}

export class WalletLockedError extends WalletError {
  constructor(message = "Your Freighter wallet is locked. Unlock it and try again.") {
    super(message, "locked");
    this.name = "WalletLockedError";
  }
}

export class UserRejectedError extends WalletError {
  constructor(message = "You cancelled the request. No transaction was submitted.") {
    super(message, "user_rejected");
    this.name = "UserRejectedError";
  }
}

export class WalletDisconnectedError extends WalletError {
  constructor(message = "Wallet connection was lost. Reconnect Freighter to continue.") {
    super(message, "disconnected");
    this.name = "WalletDisconnectedError";
  }
}

export class WalletNetworkError extends WalletError {
  constructor(message = "Couldn't reach the wallet. Check Freighter and try again.") {
    super(message, "network");
    this.name = "WalletNetworkError";
  }
}

export class WalletTimeoutError extends WalletNetworkError {
  constructor(message = "The Freighter request timed out. Check Freighter and try again.") {
    super(message);
    this.code = "timeout";
    this.name = "WalletTimeoutError";
  }
}

/**
 * The wallet is pointed at a different Stellar network than this deployment.
 *
 * Carries both names so the UI can state the problem and the fix without
 * re-deriving anything; `message` is already user-facing copy.
 */
export class NetworkMismatchError extends WalletError {
  /** What the wallet is on, e.g. "Stellar Testnet" or "FUTURENET". */
  walletNetwork: string;
  /** What this deployment expects, e.g. "Stellar Mainnet". */
  expectedNetwork: string;
  constructor(walletNetwork: string, expectedNetwork = EXPECTED_NETWORK_LABEL) {
    super(
      `Your wallet is on ${walletNetwork} — switch it to ${expectedNetwork} to continue.`,
      "network_mismatch"
    );
    this.name = "NetworkMismatchError";
    this.walletNetwork = walletNetwork;
    this.expectedNetwork = expectedNetwork;
  }
}

// User-facing messages keyed by code. Processed before showing in the UI so
// raw provider strings — which can include method/path error context — are
// never rendered verbatim.
const MESSAGE_BY_CODE: Record<WalletErrorCode, string> = {
  not_installed:
    "Stellar Freighter extension not found. Please install it from freighter.app.",
  locked: "Your Freighter wallet is locked. Unlock it and try again.",
  user_rejected: "You cancelled the request. No transaction was submitted.",
  disconnected: "Wallet connection was lost. Reconnect Freighter to continue.",
  timeout: "The Freighter request timed out. Check Freighter and try again.",
  network: "Couldn't reach the wallet. Check Freighter and try again.",
  network_mismatch: `Your wallet is on a different Stellar network. Switch it to ${EXPECTED_NETWORK_LABEL} and try again.`,
  unknown: "The wallet returned an unexpected error. Please try again.",
};

/** Map a code to a safe message; falls back to "unknown" copy. */
export function walletMessage(code: WalletErrorCode): string {
  return MESSAGE_BY_CODE[code];
}

// Substring classifiers. Order matters: more specific patterns first.
// JWTs are three base64url segments separated by dots, so dots are allowed
// alongside the base64url character set.
const SESSION_TOKEN_SCHEMA = z.string().regex(/^[A-Za-z0-9_\-.]+$/);

const REJECTED_PATTERNS = [
  /user (denied|declined|cancelled|canceled|rejected)/i,
  /request was rejected/i,
  /user closed (the )?popup/i,
  /cancelled? by user/i,
  /permission (denied|declined)/i,
  /access (denied|declined)/i,
  /user (cancelled|canceled) the request/i,
];
const LOCKED_PATTERNS = [
  /locked/i,
  /please unlock/i,
  /unlock (your )?(freighter|wallet)/i,
  /wallet is locked/i,
  /extension is locked/i,
  /freighter is locked/i,
  /unlock to continue/i,
];
const NOT_INSTALLED_PATTERNS = [
  /not[\s_-]?installed/i,
  /extension (is )?(missing|not found)/i,
  /freighter (extension )?(not found|is missing)/i,
  /install freighter/i,
];
const NETWORK_MISMATCH_PATTERNS = [
  /network mismatch/i,
  /wrong network/i,
  /different (stellar )?network/i,
  /switch (the )?(wallet )?network/i,
];
const TIMEOUT_PATTERNS = [
  /timed? ?out/i,
  /timeout/i,
  /took too long/i,
];
const DISCONNECTED_PATTERNS = [
  /(wallet )?not connected/i,
  /no account selected/i,
  /account changed/i,
  /disconnected/i,
  /not authorized/i,
  /no active account/i,
  /account not found/i,
];
const NETWORK_PATTERNS = [
  /network/i,
  /passphrase/i,
  /couldn't reach/i,
  /failed to fetch/i,
  /connection (refused|failed|timeout)/i,
  /unreachable/i,
];

export function classifyWalletMessage(raw: string): WalletErrorCode {
  const msg = raw.toLowerCase();
  if (REJECTED_PATTERNS.some((p) => p.test(msg))) return "user_rejected";
  if (LOCKED_PATTERNS.some((p) => p.test(msg))) return "locked";
  if (NOT_INSTALLED_PATTERNS.some((p) => p.test(msg))) return "not_installed";
  if (NETWORK_MISMATCH_PATTERNS.some((p) => p.test(msg))) return "network_mismatch";
  if (DISCONNECTED_PATTERNS.some((p) => p.test(msg))) return "disconnected";
  if (TIMEOUT_PATTERNS.some((p) => p.test(msg))) return "timeout";
  if (NETWORK_PATTERNS.some((p) => p.test(msg))) return "network";
  return "unknown";
}

function errorForCode(code: WalletErrorCode, fallbackMessage?: string): WalletError {
  switch (code) {
    case "not_installed":
      return new WalletNotInstalledError();
    case "locked":
      return new WalletLockedError();
    case "user_rejected":
      return new UserRejectedError();
    case "disconnected":
      return new WalletDisconnectedError();
    case "timeout":
      return new WalletTimeoutError();
    case "network":
      return new WalletNetworkError();
    case "network_mismatch":
      return new NetworkMismatchError("a different network");
    default:
      return new WalletError(
        fallbackMessage ?? MESSAGE_BY_CODE.unknown,
        "unknown"
      );
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function extractError(result: Record<string, unknown>): string | undefined {
  const err = result.error;
  if (typeof err === "string") return err;
  if (isObject(err) && typeof err.message === "string") return err.message;
  return undefined;
}

function walletErrorFromMapping(
  mapped: WalletConnectionError
): WalletError {
  switch (mapped.code) {
    case "not_installed":
      return new WalletNotInstalledError();
    case "locked":
      return new WalletLockedError();
    case "user_rejected":
      return new UserRejectedError();
    case "timeout":
      return new WalletTimeoutError();
    case "disconnected":
      return new WalletDisconnectedError();
    case "network":
      return new WalletNetworkError();
    case "network_mismatch":
      return new NetworkMismatchError(
        mapped.walletNetwork ?? "a different network",
        mapped.expectedNetwork ?? EXPECTED_NETWORK_LABEL
      );
    default:
      return new WalletError(mapped.message, "unknown");
  }
}

function throwOnError(result: unknown): void {
  if (!isObject(result)) return;
  const err = result.error;
  const hasError =
    typeof err === "string"
      ? err.length > 0
      : err !== undefined && err !== null && err !== false;
  if (hasError) {
    // Don't pass raw provider details to the thrown error.
    throw walletErrorFromMapping(mapWalletConnectionError(result));
  }
}

export async function isFreighterAvailable(): Promise<boolean> {
  try {
    const res = await isConnected();
    if (typeof res === "boolean") return res;
    // freighter-api v4: when window.freighter is present (extension or test
    // mock) isConnected resolves to { isConnected: <object> } — truthy means
    // the wallet is reachable; the postMessage path reports a real boolean.
    if (isObject(res) && res.isConnected) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Read the already-granted public address without prompting.
 *
 * Returns `null` when the wallet is missing, locked, or has not shared an
 * account — all of which are ordinary "not connected yet" states, not errors.
 * Only the public address is read; no call here can return secret material.
 */
export async function getGrantedAddress(): Promise<string | null> {
  try {
    const res = await getAddress();
    if (typeof res === "string") return res || null;
    if (isObject(res)) {
      if (extractError(res)) return null;
      const address = res.address;
      if (typeof address === "string" && address) return address;
    }
    return null;
  } catch {
    return null;
  }
}

/** Re-export getAddress for hooks that need to detect locked state. */
export { getAddress } from "@stellar/freighter-api";

/** Network the wallet is currently pointed at, or `null` if unreadable. */
export async function getWalletNetwork(): Promise<{
  network: string;
  networkPassphrase: string;
} | null> {
  try {
    const res = await getNetworkDetails();
    if (!isObject(res) || extractError(res)) return null;
    const { network, networkPassphrase } = res;
    if (typeof networkPassphrase !== "string" || !networkPassphrase) return null;
    return {
      network: typeof network === "string" ? network : "",
      networkPassphrase,
    };
  } catch {
    return null;
  }
}

/**
 * Throw a `NetworkMismatchError` when the wallet would sign against a
 * different network than this deployment builds for.
 *
 * Silent when the network cannot be read: `getWalletNetwork` returns `null`
 * for a wallet that is missing, locked, or has not granted access, and a
 * reading we failed to take is not evidence of a mismatch. Freighter itself
 * rejects a signature carrying the wrong passphrase, so the worst case is the
 * behaviour we already had.
 */
export async function assertWalletNetwork(): Promise<void> {
  const active = await getWalletNetwork();
  if (!active) return;
  if (active.networkPassphrase === NETWORK_PASSPHRASE) return;
  throw new NetworkMismatchError(
    describeNetwork(active.networkPassphrase, active.network)
  );
}

/**
 * Read the active public key **without prompting**.
 *
 * `getAddress` resolves to an empty address (or an error field) when the
 * app has not been granted access, and never opens a Freighter popup —
 * so this is safe to call on load to find out whether a persisted
 * session can be resumed at all.
 */
export async function readWalletSnapshot(): Promise<WalletSnapshot> {
  if (!(await isFreighterAvailable())) {
    return { status: "unavailable", publicKey: null };
  }
  try {
    const res = await getAddress();
    if (isObject(res) && !extractError(res) && typeof res.address === "string") {
      return { status: "resolved", publicKey: res.address || null };
    }
  } catch {
    // The extension answered badly — treat it as "no account shared"
    // rather than "no wallet", so the user is asked to reconnect.
  }
  return { status: "resolved", publicKey: null };
}

/** Ask Freighter for the active public key (prompting for access if needed). */
export async function connectWallet(): Promise<string> {
  const available = await isFreighterAvailable();
  if (!available) {
    if (typeof window !== "undefined") {
      tabStorage.removeItem(WALLET_CONNECTED_SESSION_KEY);
    }
    const err = new WalletNotInstalledError();
    useAuth.getState().setWalletError({
      code: "not_installed",
      message: err.message,
    });
    throw err;
  }
  try {
    let res: unknown;
    try {
      res = await withTimeout(requestAccess(), 8000, "Freighter connection request timed out.");
    } catch (reqErr) {
      const walletErr = walletErrorFromMapping(
        mapWalletConnectionError(reqErr)
      );
      useAuth.getState().setWalletError({
        code: walletErr.code,
        message: walletErr.message,
      });
      throw walletErr;
    }
    throwOnError(res);
    let pk: string | undefined;
    if (typeof res === "string") pk = res;
    if (isObject(res)) {
      const r = res as Record<string, unknown>;
      pk =
        (typeof r.address === "string" ? r.address : undefined) ??
        (typeof r.publicKey === "string" ? r.publicKey : undefined);
    }
    if (!pk) {
      const fallbackRes = await withTimeout(getAddress(), 5000, "Freighter address read timed out.");
      throwOnError(fallbackRes);
      if (isObject(fallbackRes)) {
        const r = fallbackRes as Record<string, unknown>;
        pk =
          (typeof r.address === "string" ? r.address : undefined) ??
          (typeof r.publicKey === "string" ? r.publicKey : undefined);
      }
    }
    if (pk) {
      await assertWalletNetwork();
      if (typeof window !== "undefined") {
        tabStorage.setItem(WALLET_CONNECTED_SESSION_KEY, "true");
        tabStorage.setItem(WALLET_ADDRESS_SESSION_KEY, pk);
      }
      useAuth.getState().clearWalletError();
      return pk;
    }
    const emptyErr = new WalletError("Wallet returned an empty response.");
    useAuth.getState().setWalletError({
      code: emptyErr.code,
      message: emptyErr.message,
    });
    throw emptyErr;
  } catch (e) {
    if (typeof window !== "undefined") {
      // Only clear session storage for actual connection loss, not user rejection
      if (e instanceof WalletError && e.code !== "user_rejected") {
        tabStorage.removeItem(WALLET_CONNECTED_SESSION_KEY);
      }
    }
    const finalErr =
      e instanceof WalletError
        ? e
        : walletErrorFromMapping(mapWalletConnectionError(e));
    useAuth.getState().setWalletError({
      code: finalErr.code,
      message: finalErr.message,
    });
    throw finalErr;
  }
}

/**
 * Silent auto-reconnect fallback on reload if connection state
 * was previously persisted in session storage.
 *
 * Retries transient failures (network, timeout) with exponential backoff
 * so a momentary extension hiccup does not silently drop a valid session.
 * Non-retryable failures (locked, not installed, no account) return
 * immediately with the appropriate reason.
 *
 * Returns the public key if reconnection succeeds, or an object
 * describing why it failed (locked, disconnected, etc.) so the UI
 * can surface a helpful message instead of silently dropping the session.
 */
export async function autoReconnectWallet(): Promise<
  | { success: true; publicKey: string }
  | { success: false; reason: "not_previously_connected" | "wallet_unavailable" | "locked" | "no_account" | "error"; message: string }
> {
  if (typeof window === "undefined") {
    return { success: false, reason: "wallet_unavailable", message: "Wallet not available in this environment" };
  }
  const isPreviouslyConnected = tabStorage.getItem(WALLET_CONNECTED_SESSION_KEY) === "true";
  if (!isPreviouslyConnected) {
    return { success: false, reason: "not_previously_connected", message: "No previous wallet connection found" };
  }

  // Codes that can resolve on their own — the extension may be mid-load.
  const transientCodes: WalletErrorCode[] = ["network", "timeout", "unknown"];

  const maxRetries = 2;
  const retryDelayMs = 800;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      // Exponential backoff: 0, 800ms, 1600ms
      if (attempt > 0) {
        await new Promise((res) =>
          setTimeout(res, retryDelayMs * Math.pow(2, attempt - 1))
        );
      }

      const available = await withTimeout(
        isFreighterAvailable(),
        5000,
        "Freighter availability check timed out."
      );
      if (!available) {
        // Not installed is never transient — stop retrying immediately.
        tabStorage.removeItem(WALLET_CONNECTED_SESSION_KEY);
        return { success: false, reason: "wallet_unavailable", message: "Freighter extension not found. Please install it and refresh." };
      }
      const address = await withTimeout(
        getGrantedAddress(),
        5000,
        "Freighter address read timed out."
      );
      if (address) {
        tabStorage.setItem(WALLET_ADDRESS_SESSION_KEY, address);
        return { success: true, publicKey: address };
      }
      // Wallet is available but no account shared - could be locked or user hasn't connected
      return { success: false, reason: "no_account", message: "Wallet is available but no account is shared. Connect your wallet to continue." };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const code = classifyWalletMessage(msg);
      if (code === "locked") {
        return { success: false, reason: "locked", message: "Your Freighter wallet is locked. Unlock it and try again." };
      }
      // Retry transient failures; bail on everything else after the last attempt.
      if (!transientCodes.includes(code) || attempt >= maxRetries) {
        tabStorage.removeItem(WALLET_CONNECTED_SESSION_KEY);
        return { success: false, reason: "error", message: walletMessage(code) };
      }
    }
  }

  // Should be unreachable, but keep the type checker happy.
  tabStorage.removeItem(WALLET_CONNECTED_SESSION_KEY);
  return { success: false, reason: "error", message: walletMessage("unknown") };
}

/**
 * Read the wallet's current account and network **without prompting**.
 *
 * `getAddress` resolves to an empty address when the app has not been
 * granted access, and `getNetworkDetails` reports the network the extension is
 * configured for. Neither opens a Freighter popup, so this is safe to
 * call on render to decide whether an action should be offered at all.
 */
export async function probeWallet(): Promise<WalletProbe> {
  if (!(await isFreighterAvailable())) {
    return { status: "unavailable", publicKey: null, networkPassphrase: null };
  }

  // getNetwork returns a label only. Use the same network details as
  // SEP-10 login so we can compare the actual passphrase.
  const [publicKey, network] = await Promise.all([getGrantedAddress(), getWalletNetwork()]);
  return {
    status: "resolved",
    publicKey,
    networkPassphrase: network?.networkPassphrase ?? null,
    networkName: network?.network ?? null,
  };
}

export async function signXdr(
  xdr: string,
  networkPassphrase: string = NETWORK_PASSPHRASE
): Promise<string> {
  // Note: rejected signatures here are surfaced via `unwrap` and NEVER
  // retried automatically — the user must explicitly retry.
  const res = await signTransaction(xdr, { networkPassphrase });
  throwOnError(res);
  if (typeof res === "string") return res;
  if (isObject(res)) {
    const r = res as Record<string, unknown>;
    const signed =
      (typeof r.signedTxXdr === "string" ? r.signedTxXdr : undefined) ??
      (typeof r.signedTransaction === "string" ? r.signedTransaction : undefined);
    if (signed) return signed;
  }
  throw new WalletError("Wallet returned an empty response.");
}

/**
 * Get detailed wallet state for UI feedback.
 * Returns a comprehensive status object that the UI can use to show
 * appropriate messages and recovery actions.
 */
export async function getWalletConnectionState(): Promise<{
  installed: boolean;
  locked: boolean;
  connected: boolean;
  publicKey: string | null;
  network: string | null;
  networkPassphrase: string | null;
}> {
  try {
    const available = await isFreighterAvailable();
    if (!available) {
      return {
        installed: false,
        locked: false,
        connected: false,
        publicKey: null,
        network: null,
        networkPassphrase: null,
      };
    }

    const [address, networkDetails] = await Promise.all([
      getGrantedAddress().catch(() => null),
      getWalletNetwork().catch(() => null),
    ]);

    // Try to detect if wallet is locked by attempting to get address
    // If getAddress throws a locked error, the wallet is locked
    let locked = false;
    if (!address) {
      try {
        await getAddress();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (mapWalletConnectionError(e).code === "locked") {
          locked = true;
        }
      }
    }

    return {
      installed: true,
      locked,
      connected: !!address,
      publicKey: address,
      network: networkDetails?.network ?? null,
      networkPassphrase: networkDetails?.networkPassphrase ?? null,
    };
  } catch {
    return {
      installed: true,
      locked: false,
      connected: false,
      publicKey: null,
      network: null,
      networkPassphrase: null,
    };
  }
}

/**
 * A signed SEP-10 challenge response may arrive as `Authorization: Bearer <jwt>`
 * or as the x-response-body payload. Accept only well-formed JWTs here so a
 * wrapper that supplies a bearer token on the wrong leg can never hand the
 * verifier a signed challenge, and so callers share one validation point.
 *
 * `api.authVerify()` already enforces `alg: ES256` on the header it decodes and
 * stamps `mismatchedAudience`/`mismatchedIssuer`; this only rejects garbage
 * before it reaches the API.
 */
export function isSessionToken(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    return SESSION_TOKEN_SCHEMA.safeParse(value).success;
  } catch {
    return false;
  }
}

/** What we read from the reply of `POST /auth/verify` so the caller can assert
 * an authenticated session without guessing whether a header, body, or empty
 * response was used. */
export type AuthVerifyEnvelope =
  | { header: { authorization: string }; body: null }
  | { header: null; body: { token: unknown } };

export function classifyAuthVerify(envelope: AuthVerifyEnvelope): "valid" | "empty" | "invalid" {
  if (envelope.body !== null) {
    if (isSessionToken(envelope.body.token)) return "valid";
    return "invalid";
  }
  if (envelope.header !== null) return "valid";
  return "empty";
}

/**
 * Generic retry wrapper with exponential backoff for wallet operations.
 *
 * Retries only on the codes listed in `retryOn`; non-retryable errors
 * (locked, user rejected, not installed, network mismatch) propagate
 * immediately. Each retry waits `retryDelayMs * Math.pow(2, attempt - 1)`
 * milliseconds, capped at 10 s, so a transient failure does not turn
 * into a long hang.
 */
export async function retryWallet<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; retryDelayMs?: number } = {},
  retryConfig: { retryOn?: WalletErrorCode[] } = {}
): Promise<T> {
  const { maxRetries = 2, retryDelayMs = 500 } = options;
  const { retryOn = ["network", "timeout", "unknown", "disconnected"] } = retryConfig;
  const cap = 10_000;

  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries) throw err;

      const code: WalletErrorCode =
        err instanceof WalletError ? err.code : classifyWalletMessage(err instanceof Error ? err.message : String(err));

      if (!retryOn.includes(code)) throw err;

      attempt++;
      const delay = Math.min(retryDelayMs * Math.pow(2, attempt - 1), cap);
      await new Promise((res) => setTimeout(res, delay));
    }
  }
}

/**
 * Full SEP-10 login, wrapped so a flaky wallet cannot strand the session.
 *
 *  1. Confirm the wallet is on the network this deployment targets.
 *  2. Request access and read the active public key, retrying on transient
 *     failures with exponential backoff and a bounded attempt count.
 *  3. Build and sign the challenge in Freighter.
 *  4. Verify the signed challenge with the API, then assert the response shape
 *     before handing the token to the auth store. A reply that is not an
 *     authenticated session is a transport bug, never a successful login.
 *
 * `login()` returns the authenticated user only when every leg has been
 * observed. Non-retryable failures (extension missing, locked, user rejected,
 * wrong network) fail on the first attempt instead of burning time on
 * retries, and every failure lands in the caller with a stable `WalletError`
 * code so the UI can show the step that actually fixes it. The signer loop
 * keeps a single `try/catch` around Freighter + API legs, so an unhandled
 * rejection from the extension or the Horizon proxy can never escape this
 * function and take the tab with it.
 */
export async function loginWithWallet(): Promise<User> {
  // SEP-10 funnel telemetry: only the stage reached, a coarse error category
  // and timing are recorded — never the public key, challenge, signed XDR,
  // token or error message (see src/lib/telemetry.ts).
  const startedAt = Date.now();
  let stage: WalletLoginStage = "connect";
  track("wallet_connect_started");

  const available = await isFreighterAvailable();
  if (!available) {
    const err = new WalletNotInstalledError();
    track("wallet_connect_failed", {
      stage,
      errorCode: "not_installed",
      durationMs: Date.now() - startedAt,
    });
    useAuth.getState().setWalletError({
      code: "not_installed",
      message: err.message,
    });
    throw err;
  }

  try {
    const publicKey = await retryWallet(
      () => connectWallet(),
      { maxRetries: 2, retryDelayMs: 500 },
      { retryOn: ["network", "timeout", "unknown", "disconnected"] }
    );

    // Checked after access is granted (Freighter only reports its network to an
    // allowed origin) and before the challenge is built: a challenge for one
    // network signed against another fails with an opaque error.
    stage = "network_check";
    await assertWalletNetwork();

    stage = "challenge";
    const challenge = await api.authChallenge(publicKey);
    track("wallet_sep10_challenge_received");

    stage = "sign";
    const signed = await signXdr(challenge.transaction, challenge.networkPassphrase);
    track("wallet_sep10_challenge_signed");

    stage = "verify";
    const { token, user } = await api.authVerify(signed);

    // The verifier is authoritative: the API never returns an unauthorized
    // token for a valid signature, so a shape it does not recognize makes the
    // transport or the backend misconfigured. Fail fast instead of seeding the
    // JWT cache with a token we cannot trust.
    if (!isSessionToken(token)) {
      throw new WalletError(
        "Wallet server returned an unexpected response. Please check Freighter and try again.",
        "network"
      );
    }

    if (!user || typeof user?.stellarPublicKey !== "string" || !user.stellarPublicKey) {
      throw new WalletError("Wallet server returned an unexpected user record.", "network");
    }

    useAuth.getState().clearWalletError();
    useAuth.getState().setSession(token, user);
    useWalletStore.getState().setConnected(true, user.stellarPublicKey);
    track("wallet_connect_succeeded", { durationMs: Date.now() - startedAt });
    return user;
  } catch (err) {
    track("wallet_connect_failed", {
      stage,
      errorCode: telemetryErrorCode(err),
      durationMs: Date.now() - startedAt,
    });
    if (err instanceof WalletError) {
      useAuth.getState().setWalletError({
        code: err.code,
        message: err.message,
      });
    } else {
      const mapped = mapWalletConnectionError(err);
      useAuth.getState().setWalletError({
        code: mapped.code,
        message: mapped.message,
      });
    }
    throw err;
  }
}

export async function logout() {
  try {
    await api.authLogout();
  } catch {
    // best effort — clear local session regardless
  }
  // Clear the selected group and active asset alongside the auth token so a
  // different wallet cannot inherit the previous account's state (#898).
  clearClientSession();
}

/**
 * Sign a settlement intent XDR and confirm it with the API
 * (which submits to the Stellar network and records the tx hash).
 */
export async function signAndConfirmSettlement(
  settlementId: string,
  xdr: string,
  networkPassphrase: string
) {
  // Validate the network passphrase matches our configuration before
  // attempting to sign. A mismatch means the API built the envelope
  // for a different network — signing would fail on submission.
  if (networkPassphrase !== NETWORK_PASSPHRASE) {
    throw new NetworkMismatchError(
      "The transaction was built for a different Stellar network."
    );
  }
  const signedXdr = await signXdr(xdr, networkPassphrase);
  return api.confirmSettlement(settlementId, { signedXdr });
}

export async function signAndConfirmTreasuryTx(
  txId: string,
  xdr: string,
  networkPassphrase: string
) {
  const signedXdr = await signXdr(xdr, networkPassphrase);
  return api.confirmTreasuryTx(txId, { signedXdr });
}

/** User-friendly message with a link, shown when Freighter is not installed. */
export function NotInstalledMessage(): ReactNode {
  return (
    <>
      Stellar Freighter extension not found. Please{" "}
      <a
        href={FREIGHTER_INSTALL_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="underline"
      >
        install it
      </a>{" "}
      and refresh the page.
    </>
  );
}

/** User-friendly message shown when Freighter is locked. */
export function LockedMessage({
  onRetry,
}: {
  onRetry?: () => void;
} = {}): ReactNode {
  return (
    <>
      Your Freighter wallet is locked. Please unlock it in the extension and{" "}
      {onRetry ? (
        <button
          type="button"
          className="underline hover:text-grape"
          onClick={onRetry}
        >
          try again
        </button>
      ) : (
        "try again"
      )}
      .
    </>
  );
}

/** User-friendly message shown when user rejects the connection request. */
export function UserRejectedMessage({
  onRetry,
}: {
  onRetry?: () => void;
} = {}): ReactNode {
  return (
    <>
      You cancelled the connection request.{" "}
      {onRetry ? (
        <button
          type="button"
          className="underline hover:text-grape"
          onClick={onRetry}
        >
          Try connecting again
        </button>
      ) : (
        "Try connecting again"
      )}
      .
    </>
  );
}
