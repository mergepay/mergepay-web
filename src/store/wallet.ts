import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import * as freighterApi from "@stellar/freighter-api";
import { browserStorage } from "../lib/browser-storage";

export type WalletConnectionStatus = "idle" | "connecting" | "connected" | "locked" | "disconnected" | "error";

export interface WalletStoreState {
  isConnected: boolean | null;
  address: string | null;
  status: WalletConnectionStatus;
  error: string | null;
  isLocked: boolean;
  setConnected: (connected: boolean | null) => void;
  setAddress: (address: string | null) => void;
  setStatus: (status: WalletConnectionStatus) => void;
  setError: (error: string | null) => void;
  setIsLocked: (isLocked: boolean) => void;
  checkSession: () => Promise<boolean>;
  reconnect: () => Promise<boolean>;
  disconnect: () => void;
}

export const useWalletStore = create<WalletStoreState>()(
  persist(
    (set, get) => ({
      isConnected: null,
      address: null,
      status: "idle",
      error: null,
      isLocked: false,

      setConnected: (isConnected) => set({ isConnected }),
      setAddress: (address) => set({ address }),
      setStatus: (status) => set({ status }),
      setError: (error) => set({ error }),
      setIsLocked: (isLocked) => set({ isLocked }),

      checkSession: async () => {
        try {
          const connectedRes = await freighterApi.isConnected();
          if (!connectedRes || !connectedRes.isConnected) {
            set({ isConnected: false, status: "disconnected", address: null });
            return false;
          }

          let addressRes;
          try {
            addressRes = await freighterApi.getAddress();
          } catch (e: any) {
            if (e?.message?.toLowerCase().includes("lock") || e?.error?.toLowerCase().includes("lock")) {
              set({ isConnected: true, isLocked: true, status: "locked", error: "Wallet is locked" });
              return false;
            }
            throw e;
          }

          if (addressRes?.error) {
            const errLower = addressRes.error.toLowerCase();
            if (errLower.includes("lock")) {
              set({ isConnected: true, isLocked: true, status: "locked", error: addressRes.error });
              return false;
            }
            set({ isConnected: false, status: "error", error: addressRes.error });
            return false;
          }

          if (addressRes?.address) {
            set({
              isConnected: true,
              address: addressRes.address,
              status: "connected",
              isLocked: false,
              error: null,
            });
            return true;
          }

          set({ isConnected: false, status: "disconnected", address: null });
          return false;
        } catch (err: any) {
          const msg = err?.message || String(err);
          if (msg.toLowerCase().includes("lock")) {
            set({ isConnected: true, isLocked: true, status: "locked", error: msg });
          } else {
            set({ isConnected: false, status: "error", error: msg });
          }
          return false;
        }
      },

      reconnect: async () => {
        set({ status: "connecting", error: null });
        try {
          const accessRes = await freighterApi.requestAccess();
          if (accessRes?.error) {
            const errLower = accessRes.error.toLowerCase();
            if (errLower.includes("lock")) {
              set({ isConnected: true, isLocked: true, status: "locked", error: accessRes.error });
              return false;
            }
            set({ isConnected: false, status: "error", error: accessRes.error });
            return false;
          }

          const address = accessRes?.address || (await freighterApi.getAddress()).address;
          if (address) {
            set({
              isConnected: true,
              address,
              status: "connected",
              isLocked: false,
              error: null,
            });
            return true;
          }

          set({ isConnected: false, status: "disconnected", error: "Failed to obtain address" });
          return false;
        } catch (err: any) {
          const msg = err?.message || String(err);
          if (msg.toLowerCase().includes("lock")) {
            set({ isConnected: true, isLocked: true, status: "locked", error: msg });
          } else {
            set({ isConnected: false, status: "error", error: msg });
          }
          return false;
        }
      },

      disconnect: () => {
        set({
          isConnected: false,
          address: null,
          status: "disconnected",
          error: null,
          isLocked: false,
        });
      },
    }),
    {
      name: "mergepay:wallet-store",
      storage: createJSONStorage(() => browserStorage),
      partialize: (state) => ({
        isConnected: state.isConnected,
        address: state.address,
      }),
    }
  )
);
