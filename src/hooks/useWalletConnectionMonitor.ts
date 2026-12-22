"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { WatchWalletChanges } from "@stellar/freighter-api";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-store";
import { evaluateWalletReadiness } from "@/lib/walletReadiness";
import { markSessionExpired } from "@/lib/api";
import { classifyTokenExpiry } from "@/lib/sessionExpiry";
import { clearClientSession } from "@/lib/sessionMonitor";
import { probeWallet, withTimeout } from "@/lib/stellar";
import { track } from "@/lib/telemetry";
import { useWalletStore } from "@/lib/wallet-store";
import { walletChangeAction } from "./useAuth";

export const WALLET_POLL_INTERVAL_MS = 30_000;

/** One watcher per authenticated shell. Only an explicit click may request a signature. */
export function useWalletConnectionMonitor(enabled: boolean): void {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const token = useAuth((s) => s.token);
  const account = useAuth((s) => s.user?.stellarPublicKey);

  useEffect(() => {
    if (!enabled || !token || !account) return;

    const expectedKey = account;
    let disposed = false;
    let checking = false;
    let generation = 0;
    const current = () => !disposed && useAuth.getState().token === token;

    function update(connected: boolean) {
      const wallet = useWalletStore.getState();
      if (wallet.isConnected === connected && (!connected || wallet.publicKey === account)) return;
      wallet.setConnected(connected, account);
      useAuth.getState().setActiveWalletPublicKey(connected ? expectedKey : null);
      if (connected && wallet.isConnected === false) {
        toast.success("Wallet reconnected.");
      } else if (!connected) {
        track("wallet_disconnected", { reason: "disconnected" });
      }
    }

    function switchAccount() {
      clearClientSession();
      queryClient.clear();
      track("wallet_disconnected", { reason: "account_changed" });
      toast.info("Freighter account changed. Please sign in again.");
    }

    async function check() {
      if (!current()) return;
      if (classifyTokenExpiry(token).state === "expired") {
        markSessionExpired();
        return;
      }
      if (checking) return;
      checking = true;
      const started = generation;
      try {
        const result = await withTimeout(probeWallet(), 5000);
        if (!current() || started !== generation) return;
        if (result.publicKey && result.publicKey !== account) {
          switchAccount();
          return;
        }
        update(evaluateWalletReadiness({ ...result, sessionPublicKey: expectedKey }).ready);
      } catch {
        if (current() && started === generation) update(false);
      } finally {
        checking = false;
      }
    }

    // A watcher notification supersedes an older, still-pending probe.
    // Polling remains available when the extension cannot start the watcher.
    let watcher: WatchWalletChanges | undefined;
    try {
      watcher = new WatchWalletChanges(2000);
      watcher.watch((params) => {
        if (!current()) return;
        generation++;
        const action = walletChangeAction(params, account);
        if (action === "changed") switchAccount();
        else if (action === "disconnected") update(false);
        else update(evaluateWalletReadiness({
          status: "resolved",
          publicKey: params.address,
          networkPassphrase: params.networkPassphrase,
          sessionPublicKey: expectedKey,
        }).ready);
      });
    } catch {
      // Focus, navigation and interval checks also work without the watcher.
    }

    void check();
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, WALLET_POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
      try {
        watcher?.stop();
      } catch {
        // Late callbacks are ignored even if the extension has disappeared.
      }
    };
  }, [enabled, token, account, pathname, queryClient]);
}
