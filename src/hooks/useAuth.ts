"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth as useAuthStore } from "@/lib/auth-store";
import {
  loginWithWallet,
  logout as walletLogout,
  isFreighterAvailable,
  WalletNotInstalledError,
} from "@/lib/stellar";
import { resetSessionExpired } from "@/lib/api";
import { clearClientSession } from "@/lib/sessionMonitor";

export type WalletChangeAction = "none" | "disconnected" | "changed";

/**
 * Pure decision for how to react to a `WatchWalletChanges` tick.
 * Extracted so account-change / disconnect logic is unit-testable without
 * mocking the Freighter watcher or React lifecycle.
 */
export function walletChangeAction(
  params: { address: string; error?: unknown },
  currentPublicKey: string
): WalletChangeAction {
  if (params.error || !params.address) return "disconnected";
  if (params.address !== currentPublicKey) return "changed";
  return "none";
}

export function useAuth() {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(false);
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const restoreStatus = useAuthStore((s) => s.restoreStatus);
  const walletError = useAuthStore((s) => s.walletError);
  const clearWalletError = useAuthStore((s) => s.clearWalletError);
  const setWalletError = useAuthStore((s) => s.setWalletError);

  const isAuthenticated = !!token;
  /** True until the persisted session has been resolved one way or another. */
  const restoring = restoreStatus !== "settled";

  const logout = useCallback(async () => {
    try {
      await walletLogout();
    } finally {
      // Groups, balances and history are all scoped to the authenticated
      // account, so nothing cached may survive into the next session.
      queryClient.clear();
      clearClientSession();
    }
  }, [queryClient]);

  const login = useCallback(async () => {
    // Detect if Freighter extension is installed before invoking connection hooks
    const available = await isFreighterAvailable();
    if (!available) {
      const err = new WalletNotInstalledError();
      useAuthStore.getState().setWalletError({
        code: "not_installed",
        message: err.message,
      });
      throw err;
    }

    setIsLoading(true);
    try {
      useAuthStore.getState().clearWalletError();
      const previous = useAuthStore.getState().user?.stellarPublicKey;
      const loggedInUser = await loginWithWallet();
      if (previous && loggedInUser.stellarPublicKey !== previous) queryClient.clear();
      resetSessionExpired();
      await queryClient.invalidateQueries();
      return loggedInUser;
    } catch (err) {
      // Error display is owned by the caller (via the central error
      // handler) so a failure is never toasted twice.
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [queryClient]);

  return {
    user,
    token,
    restoring,
    isAuthenticated,
    walletError,
    setWalletError,
    clearWalletError,
    login,
    logout,
    isLoading,
  };
}
