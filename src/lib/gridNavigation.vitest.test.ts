import { describe, expect, it } from "vitest";
import { clampGridPosition, isGridNavigationKey, nextGridPosition } from "./gridNavigation";

// 3 rows × 3 columns, every cell enabled.
const full = [
  [true, true, true],
  [true, true, true],
  [true, true, true],
];

describe("nextGridPosition (#806)", () => {
  it("moves one cell with each arrow key", () => {
    const from = { row: 1, col: 1 };
    expect(nextGridPosition("ArrowUp", from, full)).toEqual({ row: 0, col: 1 });
    expect(nextGridPosition("ArrowDown", from, full)).toEqual({ row: 2, col: 1 });
    expect(nextGridPosition("ArrowLeft", from, full)).toEqual({ row: 1, col: 0 });
    expect(nextGridPosition("ArrowRight", from, full)).toEqual({ row: 1, col: 2 });
  });

  it("stops at the edges instead of wrapping", () => {
    expect(nextGridPosition("ArrowUp", { row: 0, col: 0 }, full)).toBeNull();
    expect(nextGridPosition("ArrowLeft", { row: 0, col: 0 }, full)).toBeNull();
    expect(nextGridPosition("ArrowDown", { row: 2, col: 2 }, full)).toBeNull();
    expect(nextGridPosition("ArrowRight", { row: 2, col: 2 }, full)).toBeNull();
  });

  it("Home/End go to the ends of the row; with Ctrl or ⌘ to the ends of the grid", () => {
    const from = { row: 1, col: 1 };
    expect(nextGridPosition("Home", from, full)).toEqual({ row: 1, col: 0 });
    expect(nextGridPosition("End", from, full)).toEqual({ row: 1, col: 2 });
    expect(nextGridPosition("Home", from, full, { ctrlKey: true })).toEqual({ row: 0, col: 0 });
    expect(nextGridPosition("End", from, full, { metaKey: true })).toEqual({ row: 2, col: 2 });
  });

  it("returns null when Home/End would not move", () => {
    expect(nextGridPosition("Home", { row: 1, col: 0 }, full)).toBeNull();
    expect(nextGridPosition("End", { row: 2, col: 2 }, full, { ctrlKey: true })).toBeNull();
  });

  it("skips disabled cells and rows", () => {
    const shape = [
      [true, false, true],
      [false, false, false],
      [true, true, true],
    ];
    expect(nextGridPosition("ArrowRight", { row: 0, col: 0 }, shape)).toEqual({ row: 0, col: 2 });
    expect(nextGridPosition("ArrowDown", { row: 0, col: 0 }, shape)).toEqual({ row: 2, col: 0 });
    expect(nextGridPosition("ArrowUp", { row: 2, col: 1 }, shape)).toEqual({ row: 0, col: 0 });
  });

  it("returns null when everything in that direction is disabled", () => {
    const shape = [
      [true, false, false],
      [false, false, false],
    ];
    expect(nextGridPosition("ArrowRight", { row: 0, col: 0 }, shape)).toBeNull();
    expect(nextGridPosition("ArrowDown", { row: 0, col: 0 }, shape)).toBeNull();
  });

  it("lands on the closest cell of a shorter row", () => {
    const ragged = [[true, true, true], [true, true], [true, true, true]];
    expect(nextGridPosition("ArrowDown", { row: 0, col: 2 }, ragged)).toEqual({ row: 1, col: 1 });
  });

  it("ignores keys that are not grid keys, and empty grids", () => {
    expect(nextGridPosition("Enter", { row: 0, col: 0 }, full)).toBeNull();
    expect(nextGridPosition("PageDown", { row: 0, col: 0 }, full)).toBeNull();
    expect(nextGridPosition("ArrowDown", { row: 0, col: 0 }, [])).toBeNull();
    expect(isGridNavigationKey("ArrowUp")).toBe(true);
    expect(isGridNavigationKey("Tab")).toBe(false);
  });
});

describe("clampGridPosition (#806)", () => {
  it("keeps a position that is still valid", () => {
    expect(clampGridPosition({ row: 1, col: 2 }, full)).toEqual({ row: 1, col: 2 });
  });

  it("moves to the last row when rows below the tab stop were removed", () => {
    expect(clampGridPosition({ row: 5, col: 1 }, full)).toEqual({ row: 2, col: 1 });
  });

  it("moves to the nearest enabled cell when the tab stop was disabled", () => {
    const shape = [
      [true, true, true],
      [false, false, false],
      [true, true, true],
    ];
    expect(clampGridPosition({ row: 1, col: 1 }, shape)).toEqual({ row: 0, col: 1 });
    expect(clampGridPosition({ row: 0, col: 2 }, [[true, true, false]])).toEqual({ row: 0, col: 1 });
  });

  it("returns null for an empty or fully disabled grid", () => {
    expect(clampGridPosition({ row: 0, col: 0 }, [])).toBeNull();
    expect(clampGridPosition({ row: 0, col: 0 }, [[false, false]])).toBeNull();
  });
});
