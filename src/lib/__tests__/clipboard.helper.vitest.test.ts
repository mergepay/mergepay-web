import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { copyTextToClipboard } from "@/lib/clipboard";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("copyTextToClipboard", () => {
  it("uses navigator.clipboard when available and returns true", async () => {
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    } as any);

    const result = await copyTextToClipboard("test-xdr");
    expect(result).toBe(true);
    expect(global.navigator.clipboard.writeText).toHaveBeenCalledWith("test-xdr");
  });

  it("falls back to legacy execCommand when navigator.clipboard is unavailable", async () => {
    vi.stubGlobal("navigator", {} as any);

    const result = await copyTextToClipboard("test-xdr");
    expect(result).toBe(false);
  });
});