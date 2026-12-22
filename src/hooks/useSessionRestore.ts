"use client";

import { useCallback, useEffect } from "react";
import { useAuth, getPersistedSession, getToken } from "../lib/auth-store";
import { useWalletStore } from "../lib/wallet-store";
import {
  decideSessionRestore,
  type SessionRestoreAction,
} from "../lib/walletSession";
import { NETWORK_PASSPHRASE } from "../lib/constants";
import { probeWallet, withTimeout } from "../lib/stellar";
import { toast } from "sonner";

/** Public key the in-memory bearer token belongs to, or `null` when there is none. */
function tokenPublicKey(): string | null {
  if (!getToken()) return null;
  return useAuth.getState().user?.stellarPublicKey ?? null;
}

/**
 * Land the restore decision on store state.
 *
 * Every branch settles `restoreStatus`, because "checking" keeps the auth
 * guard on "Restoring your session…" and blocks the redirect to /login — a
 * branch that returns without settling strands the user on a spinner with no
 * wallet popup and no way to sign in.
 *
 * No branch runs a SEP-10 challenge. Re-establishing the session stays an
 * explicit click on /login: the persisted identity makes that one click
 * (the screen already names the account), and firing the challenge from load
 * would pop the wallet unasked and re-fire on every failure.
 */
function applyRestoreAction(action: SessionRestoreAction): void {
  const { setRestoreStatus, forgetWallet } = useAuth.getState();
  const wallet = useWalletStore.getState();

  switch (action) {
    case "none":
      // Nothing was persisted (or the payload was unusable): logged out.
      setRestoreStatus("settled");
      return;

    case "restore":
    case "reauthenticate":
      // A verified wallet is independent of whether SEP-10 is still needed.
      wallet.setConnected(true, useAuth.getState().user?.stellarPublicKey);
      setRestoreStatus("settled");
      return;

    case "expired":
      toast.info("Session expired. Please sign in again.");
      forgetWallet();
      wallet.setConnected(null);
      return;

    case "account_changed":
      toast.error("Freighter account switched. Please sign in again.");
      forgetWallet();
      wallet.setConnected(null);
      return;

    case "wait":
    case "await_wallet":
      // Freighter cannot confirm the account right now — absent, locked, or no
      // account shared. The persisted identity stays: it is public data, and
      // dropping it would lose the address the login screen shows the moment a
      // user dismisses a Freighter popup. `probeWallet` always resolves, so
      // "wait" is only reachable for a caller that passes a pending snapshot.
      toast.error("Freighter wallet is disconnected or locked.");
      wallet.setConnected(false);
      setRestoreStatus("settled");
      return;
  }
}

async function runRestore(): Promise<void> {
  const auth = useAuth.getState();
  auth.setRestoreStatus("checking");
  const persisted = getPersistedSession();
  const current = () => useAuth.getState().restoreStatus === "checking" &&
    useAuth.getState().user === auth.user;
  try {
    await useWalletStore.persist.rehydrate();
    if (!current()) return;
    const cached = useWalletStore.getState();
    if (!persisted) {
      cached.setConnected(null);
      applyRestoreAction("none");
      return;
    }
    if (cached.publicKey && cached.publicKey !== persisted.publicKey) {
      cached.setConnected(null);
    }
    const wallet = await withTimeout(probeWallet(), 5000);
    if (!current()) return;
    const action = decideSessionRestore({ persisted, wallet, tokenPublicKey: tokenPublicKey() });
    if (action === "reauthenticate" && wallet.networkPassphrase !== NETWORK_PASSPHRASE) {
      cached.setConnected(false);
      auth.setRestoreStatus("settled");
      toast.warning("Check your Stellar network in Freighter before signing in.");
      return;
    }
    applyRestoreAction(action);
  } catch {
    if (current()) applyRestoreAction("await_wallet");
  }
}

/**
 * Automatically checks session persistence and verifies Freighter connection status on app load.
 * Resets store state and notifies via `sonner` toast if the wallet disconnected or account switched.
 */
export function useSessionRestore() {
  const restoreStatus = useAuth((s) => s.restoreStatus);

  useEffect(() => {
    // Both reads are needed. `restoreStatus` is what re-arms this effect when
    // a caller resets it to "idle"; the live read is what stops the surfaces
    // that mount this hook from each firing their own probe — and their own toast —
    // off the same render-time "idle".
    if (restoreStatus !== "idle") return;
    if (useAuth.getState().restoreStatus !== "idle") return;

    void runRestore();
  }, [restoreStatus]);

  // Stable across renders: the app layout calls this from an effect, and a
  // fresh closure every render would re-arm that effect on every render —
  // resetting a settled restore back to "idle" forever.
  const restoreSession = useCallback(
    () => useAuth.getState().setRestoreStatus("idle"),
    []
  );

  return { restoreSession };
}
