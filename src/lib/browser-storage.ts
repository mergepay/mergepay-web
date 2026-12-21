import type { StateStorage } from "zustand/middleware";

// Accessing localStorage and calling its methods can fail independently.
// A blocked origin or a full quota must not interrupt in-memory updates.
function safeStorage(kind: "localStorage" | "sessionStorage") {
  return {
    getItem(name: string) {
      try {
        return typeof window === "undefined" ? null : window[kind].getItem(name);
      } catch {
        return null;
      }
    },
    setItem(name: string, value: string) {
      try {
        if (typeof window !== "undefined") window[kind].setItem(name, value);
      } catch {
        // Continue without persistence.
      }
    },
    removeItem(name: string) {
      try {
        if (typeof window !== "undefined") window[kind].removeItem(name);
      } catch {
        // Storage is unavailable.
      }
    },
  } satisfies StateStorage;
}

export const browserStorage = safeStorage("localStorage");
export const tabStorage = safeStorage("sessionStorage");
