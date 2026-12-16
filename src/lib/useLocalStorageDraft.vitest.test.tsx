import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocalStorageDraft, type ExpenseDraft } from "./useLocalStorageDraft";

const STORAGE_KEY = "mergepay:expense_draft:group-1";
const DRAFT: ExpenseDraft = {
  title: "",
  description: "",
  amount: "",
  assetKey: "XLM",
  payerUserId: "user-1",
  splitType: "custom",
  participants: [],
  custom: { "user-1": "12.5" },
  percent: {},
  memo: "",
  updatedAt: Date.now(),
};

describe("useLocalStorageDraft", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces autosaves by 500 ms", () => {
    const { result } = renderHook(() => useLocalStorageDraft("group-1"));

    act(() => result.current.saveDraft(DRAFT));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    act(() => vi.advanceTimersByTime(499));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      title: "",
      custom: { "user-1": "12.5" },
    });
  });

  it("restores incomplete split-only drafts and isolates them by group", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DRAFT));
    localStorage.setItem(
      "mergepay:expense_draft:group-2",
      JSON.stringify({ ...DRAFT, title: "Group two split", splitType: "equal" })
    );

    const { result, rerender } = renderHook(
      ({ groupId }: { groupId: string }) => useLocalStorageDraft(groupId),
      { initialProps: { groupId: "group-1" } }
    );
    expect(result.current.draft?.custom["user-1"]).toBe("12.5");
    expect(result.current.isRestored).toBe(true);

    rerender({ groupId: "group-2" });
    expect(result.current.draft?.title).toBe("Group two split");
  });

  it("removes expired or malformed drafts and does not restore them", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DRAFT, updatedAt: Date.now() - 7 * 24 * 60 * 60 * 1000 - 1 })
    );
    const expired = renderHook(() => useLocalStorageDraft("group-1"));
    expect(expired.result.current.isRestored).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expired.unmount();

    localStorage.setItem(STORAGE_KEY, "{corrupt");
    const malformed = renderHook(() => useLocalStorageDraft("group-1"));
    expect(malformed.result.current.isRestored).toBe(false);
  });

  it("cancels a pending autosave when the draft is discarded", () => {
    const { result } = renderHook(() => useLocalStorageDraft("group-1"));
    act(() => result.current.saveDraft(DRAFT));
    act(() => result.current.clearDraft());
    act(() => vi.advanceTimersByTime(500));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});