import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  clampGridPosition,
  isGridNavigationKey,
  nextGridPosition,
  type GridPosition,
  type GridShape,
} from "@/lib/gridNavigation";

/**
 * Marks an element as one focusable cell of a roving grid. Put it on the
 * element that should receive focus: a `role="gridcell"` element for a
 * read-only cell, or the input/button inside the gridcell for an interactive
 * one.
 */
export const GRID_CELL_ATTRIBUTE = "data-grid-cell";

/** Spread onto a cell's focus target: `<div role="gridcell" {...gridCell} />`. */
export const gridCell = { [GRID_CELL_ATTRIBUTE]: "" } as const;

/**
 * Focus ring for a grid cell: the stark, high-contrast ring the neobrutalist
 * theme uses, shown for keyboard focus only.
 */
export const gridCellFocusClass =
  "outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function isDisabled(element: HTMLElement): boolean {
  return (
    element.getAttribute("aria-disabled") === "true" ||
    (element as HTMLInputElement | HTMLButtonElement).disabled === true
  );
}

/** Text-entry controls keep the arrow keys they use to move the caret. */
function isTextEntry(element: HTMLElement): element is HTMLInputElement | HTMLTextAreaElement {
  if (element instanceof HTMLTextAreaElement) return true;
  if (!(element instanceof HTMLInputElement)) return false;
  return !["button", "checkbox", "radio", "submit", "reset", "image", "file", "range", "color"].includes(
    element.type
  );
}

/**
 * Whether a key press inside a text field should leave it for the next cell,
 * spreadsheet-style:
 * - ← only with the caret at the very start, → only at the very end;
 * - Home/End only with Ctrl/⌘ (alone they move the caret);
 * - ↑/↓ always, except in a number field (where they step the value) and a
 *   textarea (where they move between lines).
 */
function shouldLeaveTextEntry(
  element: HTMLInputElement | HTMLTextAreaElement,
  event: KeyboardEvent
): boolean {
  const { key } = event;
  if (key === "ArrowUp" || key === "ArrowDown") {
    if (element instanceof HTMLTextAreaElement) return false;
    return element.type !== "number";
  }
  if (key === "Home" || key === "End") return event.ctrlKey || event.metaKey;

  let start: number | null = null;
  let end: number | null = null;
  try {
    start = element.selectionStart;
    end = element.selectionEnd;
  } catch {
    // Some input types (email, number) do not expose a selection.
  }
  if (start === null || end === null) return true;
  if (start !== end) return false;
  return key === "ArrowLeft" ? start === 0 : start === element.value.length;
}

export interface RovingGrid<T extends HTMLElement> {
  /** Attach to the `role="grid"` element. */
  gridRef: RefObject<T>;
  /** Spread onto the `role="grid"` element. */
  gridProps: {
    ref: RefObject<T>;
    onKeyDown: (event: KeyboardEvent<T>) => void;
    onFocus: (event: FocusEvent<T>) => void;
    onBlur: (event: FocusEvent<T>) => void;
  };
}

/**
 * Roving tabindex and arrow-key navigation for a `role="grid"` (#806).
 *
 * The grid is one tab stop: exactly one cell has `tabIndex=0` (the last one
 * the user was on) and every other cell `-1`, so Tab moves past the whole
 * table in one press and back into it at the same cell. Inside, the keys in
 * `src/lib/gridNavigation.ts` move between cells.
 *
 * The grid is read from the DOM on every change — rows are the grid's
 * `role="row"` elements, cells their `[data-grid-cell]` descendants — so rows
 * can be added, removed or reordered freely:
 * - the tab stop is clamped to the nearest remaining enabled cell;
 * - if the focused cell's row is removed, focus moves to that nearest cell
 *   instead of falling back to `<body>`, so keyboard and screen-reader users
 *   keep their place;
 * - cells with `disabled` or `aria-disabled="true"` are skipped.
 */
export function useRovingGrid<T extends HTMLElement = HTMLDivElement>(): RovingGrid<T> {
  const gridRef = useRef<T>(null);
  const activeRef = useRef<GridPosition>({ row: 0, col: 0 });
  /**
   * The cell that last had focus, while focus is still in the grid. Cleared
   * when focus leaves for anything else; kept when the cell itself is removed
   * from the DOM, which is the one case where focus must be put back.
   */
  const focusedCellRef = useRef<HTMLElement | null>(null);

  /** The grid's focus targets, row by row, ignoring any nested grid. */
  const readCells = useCallback((): HTMLElement[][] => {
    const grid = gridRef.current;
    if (!grid) return [];
    const rows = Array.from(grid.querySelectorAll<HTMLElement>('[role="row"]')).filter(
      (row) => row.closest('[role="grid"], [role="treegrid"]') === grid
    );
    return rows
      .map((row) =>
        Array.from(row.querySelectorAll<HTMLElement>(`[${GRID_CELL_ATTRIBUTE}]`)).filter(
          (cell) => cell.closest('[role="row"]') === row
        )
      )
      .filter((cells) => cells.length > 0);
  }, []);

  const applyTabStops = useCallback((cells: HTMLElement[][], active: GridPosition | null) => {
    cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        const tabIndex = active && active.row === r && active.col === c ? "0" : "-1";
        // Compare the attribute, not `cell.tabIndex`: a <span> reports -1
        // with no attribute at all, and is then not focusable.
        if (cell.getAttribute("tabindex") !== tabIndex) cell.setAttribute("tabindex", tabIndex);
      })
    );
  }, []);

  const sync = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const cells = readCells();
    const shape: GridShape = cells.map((row) => row.map((cell) => !isDisabled(cell)));
    const next = clampGridPosition(activeRef.current, shape);
    if (next) activeRef.current = next;
    applyTabStops(cells, next);

    // The focused cell was removed with its row: keep the user in the grid
    // rather than dropping focus to <body>. Only then: during an ordinary
    // focus move (clicking a button below the grid, say) focus also sits on
    // <body> for a moment, and taking it back there would swallow the move.
    const lostCell = focusedCellRef.current;
    if (lostCell && !lostCell.isConnected && next) {
      focusedCellRef.current = null;
      const focused = document.activeElement;
      if (!focused || focused === document.body) cells[next.row]?.[next.col]?.focus();
    }
  }, [applyTabStops, readCells]);

  // After every render of the owner, and whenever rows change underneath it.
  useIsomorphicLayoutEffect(() => {
    sync();
  });

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => sync());
    observer.observe(grid, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled"],
    });
    return () => observer.disconnect();
  }, [sync]);

  const positionOf = useCallback((cells: HTMLElement[][], node: EventTarget | null) => {
    if (!(node instanceof Element)) return null;
    const cell = node.closest<HTMLElement>(`[${GRID_CELL_ATTRIBUTE}]`);
    if (!cell) return null;
    for (let row = 0; row < cells.length; row++) {
      const col = cells[row]!.indexOf(cell);
      if (col !== -1) return { position: { row, col }, cell };
    }
    return null;
  }, []);

  const onFocus = useCallback(
    (event: FocusEvent<T>) => {
      const cells = readCells();
      const found = positionOf(cells, event.target);
      focusedCellRef.current = found?.cell ?? null;
      if (!found) return;
      activeRef.current = found.position;
      applyTabStops(cells, found.position);
    },
    [applyTabStops, positionOf, readCells]
  );

  const onBlur = useCallback((event: FocusEvent<T>) => {
    const grid = gridRef.current;
    const next = event.relatedTarget;
    if (grid && next instanceof Node && grid.contains(next)) return;
    // Focus left the grid. A cell that blurs because it is being removed is
    // not the user leaving, so its record is kept for `sync` to act on.
    if (event.target.isConnected) focusedCellRef.current = null;
  }, []);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<T>) => {
      if (event.defaultPrevented || event.altKey || !isGridNavigationKey(event.key)) return;
      const cells = readCells();
      const found = positionOf(cells, event.target);
      if (!found) return;
      const target = event.target as HTMLElement;
      if (isTextEntry(target) && !shouldLeaveTextEntry(target, event)) return;

      const shape: GridShape = cells.map((row) => row.map((cell) => !isDisabled(cell)));
      const next = nextGridPosition(event.key, found.position, shape, event);
      if (!next) return;
      event.preventDefault();
      activeRef.current = next;
      applyTabStops(cells, next);
      const nextCell = cells[next.row]![next.col]!;
      nextCell.focus();
      // Landing in a text field selects its value, as a spreadsheet does, so
      // typing replaces it and the arrows keep working from either end.
      if (isTextEntry(nextCell)) nextCell.select?.();
    },
    [applyTabStops, positionOf, readCells]
  );

  return { gridRef, gridProps: { ref: gridRef, onKeyDown, onFocus, onBlur } };
}
