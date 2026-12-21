"use client";

/**
 * Persistent fiat currency preference (#228).
 *
 * Stores the user's preferred target fiat currency for displaying
 * approximate fiat equivalents alongside crypto amounts. Persisted to
 * localStorage so the preference survives page reloads.
 */

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { SupportedFiatCurrency } from "@/lib/currency";

interface FiatPreferenceState {
  /** The currently selected fiat currency code. */
  preferredCurrency: SupportedFiatCurrency;
  /** Set the preferred currency. */
  setPreferredCurrency: (currency: SupportedFiatCurrency) => void;
}

function safeStorage() {
  if (typeof window === "undefined") {
    return {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
  }
  return {
    getItem: (name: string) => {
      try {
        return window.localStorage.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name: string, value: string) => {
      try {
        window.localStorage.setItem(name, value);
      } catch {}
    },
    removeItem: (name: string) => {
      try {
        window.localStorage.removeItem(name);
      } catch {}
    },
  };
}

export const useFiatPreference = create<FiatPreferenceState>()(
  persist(
    (set) => ({
      preferredCurrency: "USD",
      setPreferredCurrency: (currency) => set({ preferredCurrency: currency }),
    }),
    {
      name: "mergepay:fiat-preference",
      version: 1,
      storage: createJSONStorage(() => safeStorage()),
      partialize: (state) => ({ preferredCurrency: state.preferredCurrency }),
    }
  )
);
