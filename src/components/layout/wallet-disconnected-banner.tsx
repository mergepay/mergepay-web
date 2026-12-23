"use client";

import { useState } from "react";
import { WalletError } from "@/lib/stellar";
import { showWalletErrorToast } from "@/lib/walletToasts";
import { toast } from "sonner";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useWalletConnectionMonitor } from "@/hooks/useWalletConnectionMonitor";
import { useWalletStore } from "@/lib/wallet-store";
import { handleApiError } from "@/lib/errorHandler";

/**
 * Persistent, non-intrusive banner shown at the top of the app when the
 * Freighter wallet disconnects mid-session (locked wallet, suspended tab,
 * extension reload). Offers a one-click reconnect that re-runs the SEP-10
 * login flow; on success the banner disappears and data refreshes.
 *
 * Also hosts the single {@link useWalletConnectionMonitor} instance — it is
 * rendered exactly once, inside AppShell, so the poll runs for the whole
 * authenticated session.
 */
export function WalletDisconnectedBanner() {
  const { token, login } = useAuth();
  const [reconnecting, setReconnecting] = useState(false);
  const [failed, setFailed] = useState(false);

  useWalletConnectionMonitor(Boolean(token));

  const isConnected = useWalletStore((s) => s.isConnected);

  if (!token || isConnected !== false) return null;

  async function reconnect() {
    setReconnecting(true);
    setFailed(false);
    try {
      // The full SEP-10 login sequence (challenge → sign → verify), the
      // same flow used for the initial sign-in.
      await login();
      // Dismiss the banner now rather than on the monitor's next poll;
      // login() has already refreshed every query.
      useWalletStore.getState().setConnected(true);
      toast.success("Wallet reconnected");
    } catch (e) {
      // `login()` rethrows and leaves display to its caller (see
      // useAuth), so the banner owns the message (#1022): a typed wallet
      // failure gets its remediation toast, anything else the central
      // handler. The banner stays up with a retry state.
      setFailed(true);
      if (e instanceof WalletError) {
        showWalletErrorToast(e.code, e.message);
      } else {
        handleApiError(e, "Could not reconnect your wallet. Please try again.");
      }
    } finally {
      setReconnecting(false);
    }
  }

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b-3 border-ink bg-butter px-4 py-2.5 md:px-8"
    >
      <p className="flex items-center gap-2 text-sm font-bold">
        <Wallet className="h-4 w-4 shrink-0" />
        {failed
          ? "Reconnect failed. Unlock Freighter, then try again."
          : "Couldn’t confirm your wallet. Check Freighter and reconnect."}
      </p>
      <Button size="sm" onClick={reconnect} loading={reconnecting} data-testid="wallet-reconnect">
        {failed ? "Try again" : "Reconnect"}
      </Button>
    </div>
  );
}
