import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useLocalStorageDraft } from "../useLocalStorageDraft";

describe("useLocalStorageDraft", () => {
  const TEST_KEY = "test:draft:key";

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("returns default value when localStorage is empty", () => {
    const { result } = renderHook(() =>
      useLocalStorageDraft({ key: TEST_KEY, defaultValue: { title: "" } })
    );

    expect(result.current.draft).toEqual({ title: "" });
    expect(result.current.isRestored).toBe(false);
  });

  it("restores draft from localStorage when present and valid", () => {
    localStorage.setItem(TEST_KEY, JSON.stringify({ title: "Saved Draft" }));

    const { result } = renderHook(() =>
      useLocalStorageDraft({ key: TEST_KEY, defaultValue: { title: "" } })
    );

    expect(result.current.draft).toEqual({ title: "Saved Draft" });
    expect(result.current.isRestored).toBe(true);
  });

  it("falls back safely on corrupted JSON in localStorage", () => {
    localStorage.setItem(TEST_KEY, "corrupted-json-not-an-object");

    const { result } = renderHook(() =>
      useLocalStorageDraft({ key: TEST_KEY, defaultValue: { title: "default" } })
    );

    expect(result.current.draft).toEqual({ title: "default" });
    expect(result.current.isRestored).toBe(false);
  });

  it("saves draft and clears draft correctly", () => {
    const { result } = renderHook(() =>
      useLocalStorageDraft({ key: TEST_KEY, defaultValue: { title: "" } })
    );

    act(() => {
      result.current.saveDraft({ title: "My New Draft" });
    });

    expect(result.current.draft).toEqual({ title: "My New Draft" });
    expect(localStorage.getItem(TEST_KEY)).toEqual(
      JSON.stringify({ title: "My New Draft" })
    );

    act(() => {
      result.current.clearDraft();
    });

    expect(result.current.draft).toEqual({ title: "" });
    expect(result.current.isRestored).toBe(false);
    expect(localStorage.getItem(TEST_KEY)).toBeNull();
  });
});
