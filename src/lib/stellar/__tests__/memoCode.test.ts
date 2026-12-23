import { describe, expect, it } from "vitest";
import { parseMemoMemoCode } from "../transactions";

describe("parseMemoMemoCode", () => {
  it("parses a valid MP: code correctly", () => {
    expect(parseMemoMemoCode("MP:TRIP123")).toBe("TRIP123");
    expect(parseMemoMemoCode("MP:dinner-8f3a")).toBe("dinner-8f3a");
  });

  it("returns null for missing or empty memos", () => {
    expect(parseMemoMemoCode(null)).toBeNull();
    expect(parseMemoMemoCode(undefined)).toBeNull();
    expect(parseMemoMemoCode("")).toBeNull();
    expect(parseMemoMemoCode("   ")).toBeNull();
  });

  it("returns null when MP: prefix is missing", () => {
    expect(parseMemoMemoCode("TRIP123")).toBeNull();
    expect(parseMemoMemoCode("custom:ref")).toBeNull();
  });

  it("returns null when code portion is empty after prefix", () => {
    expect(parseMemoMemoCode("MP:")).toBeNull();
    expect(parseMemoMemoCode("MP:   ")).toBeNull();
  });
});
