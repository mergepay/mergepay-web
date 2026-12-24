"use client";

import { useState } from "react";
import { useWalletStore } from "../store/wallet";
import { Button } from "./ui/button";
import { AlertCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";

export function WalletReconnectBanner() {
  const isConnected = useWalletStore((s) => s.isConnected);
  const isLocked = useWalletStore((s) => s.isLocked);
  const status = useWalletStore((s) => s.status);
  const error = useWalletStore((s) => s.error);
  const reconnect = useWalletStore((s) => s.reconnect);
  const checkSession = useWalletStore((s) => s.checkSession);

  const [loading, setLoading] = useState(false);

  const needsReconnect = isConnected === false || isLocked || status === "locked" || status === "disconnected";

  if (!needsReconnect) return null;

  async function handleReconnect() {
    setLoading(true);
    try {
      const success = await reconnect();
      if (success) {
        toast.success("Wallet reconnected successfully");
      } else {
        await checkSession();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to reconnect wallet");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-amber-500 text-black px-4 py-3 border-b-4 border-black font-mono flex items-center justify-between shadow-[0_4px_0_0_#000] z-50 relative">
      <div className="flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <div>
          <span className="font-bold uppercase tracking-wide">Wallet Connection Lost: </span>
          <span>{error || (isLocked ? "Freighter wallet is locked." : "Your connection to Freighter was dropped.")}</span>
        </div>
      </div>
      <Button
        onClick={handleReconnect}
        disabled={loading}
        className="bg-white text-black border-2 border-black px-4 py-1 font-bold shadow-[2px_2px_0_0_#000] hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none transition-all flex items-center gap-2"
      >
        <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        {loading ? "Connecting..." : "Reconnect Wallet"}
      </Button>
    </div>
  );
}
