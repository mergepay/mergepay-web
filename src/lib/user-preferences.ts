'use client';

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

export interface UserPreferences {
  theme: "light" | "dark" | "system";
  currencyDisplay: "token" | "fiat" | "both";
  compactView: boolean;
  defaultCurrency: string;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: "light",
  currencyDisplay: "both",
  compactView: false,
  defaultCurrency: "USD",
};

export const USER_PREFERENCES_STORAGE_KEY = "mergepay.user_preferences";

type StorageLike = Pick<StateStorage, "getItem" | "setItem" | "removeItem">;

function createSafeStorage(resolveStorage?: () => Storage | null | undefined): StorageLike {
  const memory = new Map<string, string>();
  const getBackend = (): Storage | null => {
    try {
      if (resolveStorage) return resolveStorage() ?? null;
      if (typeof window === "undefined") return null;
      return window.localStorage ?? null;
    } catch {
      return null;
    }
  };
  return {
    getItem(name) {
      const storage = getBackend();
      if (storage) {
        try {
          const value = storage.getItem(name);
          if (value !== null) return value;
        } catch {}
      }
      return memory.get(name) ?? null;
    },
    setItem(name, value) {
      memory.set(name, value);
      const storage = getBackend();
      if (!storage) return;
      try {
        storage.setItem(name, value);
      } catch {}
    },
    removeItem(name) {
      memory.delete(name);
      const storage = getBackend();
      if (!storage) return;
      try {
        storage.removeItem(name);
      } catch {}
    },
  };
}

const safeStorage = createSafeStorage();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sanitizeUserPreferences(value: unknown): UserPreferences {
  if (!isRecord(value)) return { ...DEFAULT_USER_PREFERENCES };
  const theme = value.theme === "dark" || value.theme === "system" ? value.theme : "light";
  const currencyDisplay =
    value.currencyDisplay === "token" || value.currencyDisplay === "fiat"
      ? value.currencyDisplay
      : "both";
  return {
    theme,
    currencyDisplay,
    compactView: typeof value.compactView === "boolean" ? value.compactView : DEFAULT_USER_PREFERENCES.compactView,
    defaultCurrency:
      typeof value.defaultCurrency === "string" && value.defaultCurrency.trim()
        ? value.defaultCurrency
        : DEFAULT_USER_PREFERENCES.defaultCurrency,
  };
}

interface UserPreferencesState extends UserPreferences {
  hydrated: boolean;
  setPreferences: (patch: Partial<UserPreferences>) => void;
  resetPreferences: () => void;
}

export const useUserPreferencesStore = create<UserPreferencesState>()(
  persist(
    (set) => ({
      ...DEFAULT_USER_PREFERENCES,
      hydrated: false,
      setPreferences: (patch) =>
        set((state) => ({
          ...state,
          ...sanitizeUserPreferences({ ...state, ...patch }),
        })),
      resetPreferences: () => set({ ...DEFAULT_USER_PREFERENCES, hydrated: true }),
    }),
    {
      name: USER_PREFERENCES_STORAGE_KEY,
      storage: createJSONStorage(() => safeStorage),
      version: 1,
      partialize: (state) => ({
        theme: state.theme,
        currencyDisplay: state.currencyDisplay,
        compactView: state.compactView,
        defaultCurrency: state.defaultCurrency,
      }),
      merge: (persisted, current) => ({
        ...current,
        ...sanitizeUserPreferences(persisted),
      }),
      migrate: (persisted) => sanitizeUserPreferences(persisted),
      onRehydrateStorage: () => (state) => {
        state?.setPreferences({});
        // mark hydrated without changing values
        useUserPreferencesStore.setState({ hydrated: true });
      },
    }
  )
);

export function getStoredUserPreferences(): UserPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_USER_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(USER_PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw);
    const state = isRecord(parsed) && isRecord(parsed.state) ? parsed.state : parsed;
    return sanitizeUserPreferences(state);
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function setStoredUserPreferences(prefs: Partial<UserPreferences>): UserPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_USER_PREFERENCES };
  try {
    const next = sanitizeUserPreferences({ ...getStoredUserPreferences(), ...prefs });
    useUserPreferencesStore.setState({ ...next, hydrated: true });
    // persist middleware writes via storage; also ensure immediate write for legacy callers
    window.localStorage.setItem(
      USER_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ state: next, version: 1 })
    );
    return next;
  } catch {
    return getStoredUserPreferences();
  }
}
