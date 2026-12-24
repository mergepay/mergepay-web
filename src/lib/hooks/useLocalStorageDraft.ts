import { useState, useEffect, useCallback, useRef } from "react";

export interface UseLocalStorageDraftOptions<T> {
  key: string;
  defaultValue: T;
  enabled?: boolean;
}

export function useLocalStorageDraft<T>({
  key,
  defaultValue,
  enabled = true,
}: UseLocalStorageDraftOptions<T>) {
  const [draft, setDraft] = useState<T>(defaultValue);
  const [isRestored, setIsRestored] = useState(false);
  // Callers usually pass an inline object; keep it in a ref so a fresh literal
  // on every render does not retrigger the restore effect (render loop).
  const defaultRef = useRef(defaultValue);
  defaultRef.current = defaultValue;

  // Load from localStorage on mount or key change
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    try {
      const item = window.localStorage.getItem(key);
      if (item !== null) {
        const parsed = JSON.parse(item);
        if (parsed !== null && typeof parsed === "object") {
          setDraft(parsed);
          setIsRestored(true);
        }
      }
    } catch {
      // Corrupted storage or security error fallback to default
      setDraft(defaultRef.current);
    }
  }, [key, enabled]);

  // Save draft to localStorage whenever draft changes (after initial mount)
  const saveDraft = useCallback(
    (value: T) => {
      setDraft(value);
      if (!enabled || typeof window === "undefined") return;
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore quota/security errors
      }
    },
    [key, enabled]
  );

  const clearDraft = useCallback(() => {
    setDraft(defaultRef.current);
    setIsRestored(false);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore errors
    }
  }, [key]);

  const acknowledgeRestored = useCallback(() => {
    setIsRestored(false);
  }, []);

  return {
    draft,
    isRestored,
    saveDraft,
    clearDraft,
    acknowledgeRestored,
  };
}
