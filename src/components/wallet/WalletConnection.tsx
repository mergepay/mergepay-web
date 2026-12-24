"use client";

import React, { useState, useCallback, useEffect, useRef } from "react";
import { Wallet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useAuth as useAuthStore, type WalletConnectionError } from "@/lib/auth-store";
import { isFreighterAvailable } from "@/lib/stellar";
import { mapWalletConnectionError } from "@/lib/stellar/walletErrors";
import { showWalletConnectionErrorToast } from "@/lib/walletToasts";
import { tryReconnectLastWallet } from "@/lib/wallet/reconnect";
import { WalletWarningDialog } from "./WalletWarningDialog";

export interface WalletConnectionProps {
  onConnect?: () => Promise<void> | void;
  className?: string;
  variant?: "primary" | "secondary" | "lime" | "outline";
  size?: "sm" | "md" | "lg";
}

/**
 * Neobrutalist wallet connection trigger with robust error handling,
 * Freighter availability detection, and retry dialog integration (#716).
 */
export function WalletConnection({
  onConnect,
  className = "",
  variant = "primary",
  size = "md",
}: WalletConnectionProps) {
  const { login } = useAuth();
  const lastWalletAddress = useAuthStore((s) => s.lastWalletAddress);
  const signedInUser = useAuthStore((s) => s.user);
  const setLastWalletAddress = useAuthStore((s) => s.setLastWalletAddress);
  const walletError = useAuthStore((s) => s.walletError);
  const setWalletError = useAuthStore((s) => s.setWalletError);
  const clearWalletError = useAuthStore((s) => s.clearWalletError);

  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const autoReconnectTried = useRef(false);
  const connectingRef = useRef(false);
  const connectRef = useRef<() => void>(() => {});
  useEffect(() => {
    // Reconnect silently when the persisted address is still the authorized
    // Freighter account; otherwise forget it and show the normal connect flow.
    if (!lastWalletAddress || signedInUser || autoReconnectTried.current) return;
    autoReconnectTried.current = true;
    void (async () => {
      const active = await tryReconnectLastWallet(lastWalletAddress);
      if (!active) {
        setLastWalletAddress(null);
        return;
      }
      try {
        await login();
      } catch {
        // Leave the connect button available; the user can retry manually.
      }
    })();
  }, [lastWalletAddress, signedInUser, login, setLastWalletAddress]);

  const connect = useCallback(async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setLoading(true);
    try {
      // 1. Detect if Freighter extension is installed before invoking connection hooks
      const available = await isFreighterAvailable();
      if (!available) {
        const mapped: WalletConnectionError = mapWalletConnectionError({
          name: "NotFoundError",
          message: "Freighter browser extension was not detected in this browser.",
        });
        setWalletError(mapped);
        showWalletConnectionErrorToast(mapped, {}, () => connectRef.current());
        setDialogOpen(true);
        return;
      }

      clearWalletError();

      if (onConnect) {
        await onConnect();
      } else {
        await login();
      }
      setDialogOpen(false);
    } catch (e) {
      setDialogOpen(true);
      const mapped = mapWalletConnectionError(e);
      setWalletError(mapped);
      showWalletConnectionErrorToast(e, {}, () => connectRef.current());
    } finally {
      connectingRef.current = false;
      setLoading(false);
    }
  }, [clearWalletError, login, onConnect, setWalletError]);

  useEffect(() => {
    connectRef.current = () => {
      void connect();
    };
  }, [connect]);

  const handleCloseDialog = useCallback(() => {
    setDialogOpen(false);
    clearWalletError();
  }, [clearWalletError]);

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={connect}
        disabled={loading}
        className={className}
        data-testid="wallet-connection-trigger"
      >
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Connecting...
          </>
        ) : (
          <>
            <Wallet className="mr-2 h-4 w-4" />
            Connect Freighter
          </>
        )}
      </Button>

      <WalletWarningDialog
        open={dialogOpen || Boolean(walletError)}
        error={walletError}
        onClose={handleCloseDialog}
        onRetry={connect}
        isRetrying={loading}
      />
    </>
  );
}
