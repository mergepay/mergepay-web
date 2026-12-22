"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { browserStorage } from "./browser-storage";
import { STELLAR_NETWORK } from "./constants";

interface WalletPreference {
  publicKey: string | null;
  network: typeof STELLAR_NETWORK;
  wasConnected: boolean;
}

export const WALLET_STORAGE_KEY = "mergepay-wallet-preference";

function publicAddress(value: unknown): string | null {
  return typeof value === "string" && /^G[A-Z2-7]{55}$/.test(value) ? value : null;
}

/**
 * Live Freighter wallet connectivity, as seen by the connection monitor
 * (src/hooks/useWalletConnectionMonitor.ts).
 *
 * This is deliberately separate from the auth session: a user can hold a
 * valid JWT while their wallet extension is locked or disconnected, and
 * wallet-dependent actions (signing settlements, treasury transfers) must
 * be paused until it is reconnected.
 */
interface WalletConnectionState extends WalletPreference {
  /**
   * `null` = not yet determined (initial state, or signed out),
   * `true` = Freighter reports connected, `false` = disconnected/locked.
   */
  isConnected: boolean | null;
  setConnected: (connected: boolean | null, publicKey?: string) => void;
}

export const useWalletStore = create<WalletConnectionState>()(
  persist(
    (set) => ({
      isConnected: null,
      publicKey: null,
      network: STELLAR_NETWORK,
      wasConnected: false,
      setConnected: (isConnected, key) =>
        set((state) => ({
          isConnected,
          publicKey: isConnected === null ? null : key === undefined ? state.publicKey : publicAddress(key),
          wasConnected: isConnected === true,
        })),
    }),
    {
      name: WALLET_STORAGE_KEY,
      storage: createJSONStorage<WalletPreference>(() => browserStorage),
      skipHydration: true,
      partialize: ({ publicKey, network, wasConnected }) => ({ publicKey, network, wasConnected }),
      // Persisted preferences can seed display, never the live connection.
      merge: (raw, current) => {
        const saved = raw as Partial<WalletPreference> | null;
        const publicKey = publicAddress(saved?.publicKey);
        if (!publicKey || saved?.network !== STELLAR_NETWORK || typeof saved.wasConnected !== "boolean") {
          return current;
        }
        return { ...current, publicKey, wasConnected: saved.wasConnected };
      },
    }
  )
);

/**
 * Convenience selector: true only when the wallet is known to be
 * disconnected. Unknown (monitor hasn't reported yet) is treated as
 * connected so the UI never locks on first paint.
 */
export function useWalletDisconnected(): boolean {
  return useWalletStore((s) => s.isConnected === false);
}
