import { useState, useEffect, useCallback, useRef } from "react";

export interface ExpenseDraft {
  title: string;
  description: string;
  amount: string;
  fiatCurrency?: string;
  fiatAmount?: string;
  rateOverride?: string;
  assetKey: string;
  payerUserId: string;
  splitType: string;
  participants: string[];
  custom: Record<string, string>;
  percent: Record<string, string>;
  memo: string;
  receiptUrl?: string | null;
  updatedAt?: number;
  participantsCustomized?: boolean;
}

const STORAGE_PREFIX = "mergepay:expense_draft:";
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SAVE_DEBOUNCE_MS = 500;

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function isExpenseDraft(value: unknown): value is ExpenseDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.title === "string" &&
    typeof draft.description === "string" &&
    typeof draft.amount === "string" &&
    typeof draft.assetKey === "string" &&
    typeof draft.payerUserId === "string" &&
    (draft.splitType === "equal" || draft.splitType === "custom" || draft.splitType === "percentage") &&
    Array.isArray(draft.participants) &&
    draft.participants.every((id) => typeof id === "string") &&
    isStringRecord(draft.custom) &&
    isStringRecord(draft.percent) &&
    typeof draft.memo === "string" &&
    typeof draft.updatedAt === "number" &&
    Number.isFinite(draft.updatedAt) &&
    (draft.participantsCustomized === undefined || typeof draft.participantsCustomized === "boolean")
  );
}

function hasExpenseDraftContent(draft: ExpenseDraft): boolean {
  return Boolean(
    draft.title.trim() ||
      draft.description.trim() ||
      draft.amount.trim() ||
      draft.fiatAmount?.trim() ||
      draft.rateOverride?.trim() ||
      draft.memo.trim() ||
      draft.receiptUrl ||
      draft.assetKey !== "XLM" ||
      draft.splitType !== "equal" ||
      draft.participantsCustomized ||
      Object.values(draft.custom).some((value) => value.trim()) ||
      Object.values(draft.percent).some((value) => value.trim())
  );
}

export function getLocalStorageDraft<T = Record<string, string>>(
  key: string
): { restored: boolean; data: T | null } {
  if (typeof window === "undefined") {
    return { restored: false, data: null };
  }
  try {
    const storage = window.localStorage;
    const stored = storage.getItem(key);
    if (!stored) {
      return { restored: false, data: null };
    }
    const parsed: unknown = JSON.parse(stored);
    if (
      !isExpenseDraft(parsed) ||
      Date.now() - parsed.updatedAt! > DRAFT_TTL_MS ||
      parsed.updatedAt! > Date.now()
    ) {
      storage.removeItem(key);
      return { restored: false, data: null };
    }
    return hasExpenseDraftContent(parsed)
      ? { restored: true, data: parsed as T }
      : { restored: false, data: null };
  } catch (e) {
    console.warn(`Error reading localStorage key "${key}":`, e);
    return { restored: false, data: null };
  }
}

export function saveLocalStorageDraft<T = Record<string, unknown>>(
  key: string,
  data: T
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.warn(`Error setting localStorage key "${key}":`, e);
  }
}

export function clearLocalStorageDraft(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch (e) {
    console.warn(`Error removing localStorage key "${key}":`, e);
  }
}

export function useLocalStorageDraft(groupId: string) {
  const key = `${STORAGE_PREFIX}${groupId}`;
  const [draft, setDraft] = useState<ExpenseDraft | null>(null);
  const [isRestored, setIsRestored] = useState<boolean>(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWrite = useRef<{ key: string; data: ExpenseDraft } | null>(null);

  const flushPendingWrite = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const pending = pendingWrite.current;
    pendingWrite.current = null;
    if (pending) saveLocalStorageDraft(pending.key, pending.data);
  }, []);

  useEffect(() => () => flushPendingWrite(), [flushPendingWrite]);

  useEffect(() => {
    setDraft(null);
    setIsRestored(false);
    if (typeof window === "undefined" || !groupId) return;
    const { restored, data } = getLocalStorageDraft<ExpenseDraft>(key);
    if (restored && data) {
        setDraft(data);
        setIsRestored(true);
    }
  }, [key, groupId]);

  const saveDraft = useCallback(
    (newDraft: ExpenseDraft) => {
      if (typeof window === "undefined" || !groupId) return;
      const draftWithTime = { ...newDraft, updatedAt: Date.now() };
      pendingWrite.current = { key, data: draftWithTime };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flushPendingWrite, SAVE_DEBOUNCE_MS);
      setDraft(draftWithTime);
    },
    [key, groupId, flushPendingWrite]
  );

  const clearDraft = useCallback(() => {
    if (typeof window === "undefined" || !groupId) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pendingWrite.current = null;
    clearLocalStorageDraft(key);
    setDraft(null);
    setIsRestored(false);
  }, [key, groupId]);

  const acknowledgeRestored = useCallback(() => {
    setIsRestored(false);
  }, []);

  return {
    draft,
    isRestored,
    saveDraft,
    clearDraft,
    acknowledgeRestored,
    dismissRestored: acknowledgeRestored,
  };
}
