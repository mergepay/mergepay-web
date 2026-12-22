/**
 * Arrow-key navigation rules for data grids (#806).
 *
 * Pure, so the movement rules are unit-tested without a DOM; the React side
 * (roving tabindex, focus, ARIA wiring) lives in `src/hooks/useRovingGrid.ts`.
 *
 * Follows the WAI-ARIA Authoring Practices "Data Grid" keyboard model:
 *
 * | Key              | Moves to                                            |
 * |------------------|-----------------------------------------------------|
 * | ↑ / ↓            | same column in the previous / next row              |
 * | ← / →            | previous / next cell in the row                     |
 * | Home / End       | first / last cell in the row                        |
 * | Ctrl+Home / End  | first cell of the first row / last cell of the last |
 *
 * Movement stops at the edges (no wrapping), skips disabled cells, and, when
 * rows have different lengths, lands on the closest cell of a shorter row.
 */

export interface GridPosition {
  row: number;
  col: number;
}

/**
 * The grid's shape: one entry per row, one boolean per cell, `true` when the
 * cell can take focus and `false` when it is disabled.
 */
export type GridShape = readonly (readonly boolean[])[];

export type GridNavigationKey =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End";

const NAVIGATION_KEYS = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

export function isGridNavigationKey(key: string): key is GridNavigationKey {
  return NAVIGATION_KEYS.has(key);
}

function isEnabled(shape: GridShape, row: number, col: number): boolean {
  return shape[row]?.[col] === true;
}

/** First (or last) enabled cell of `row`, or null when the row has none. */
function edgeOfRow(shape: GridShape, row: number, fromEnd: boolean): GridPosition | null {
  const cells = shape[row] ?? [];
  if (fromEnd) {
    for (let col = cells.length - 1; col >= 0; col--) {
      if (cells[col]) return { row, col };
    }
  } else {
    for (let col = 0; col < cells.length; col++) {
      if (cells[col]) return { row, col };
    }
  }
  return null;
}

/**
 * The enabled cell of `row` closest to `col`, preferring the cell itself,
 * then the nearest one to its left, then to its right.
 */
function nearestInRow(shape: GridShape, row: number, col: number): GridPosition | null {
  const cells = shape[row] ?? [];
  if (cells.length === 0) return null;
  const start = Math.min(col, cells.length - 1);
  for (let distance = 0; distance < cells.length; distance++) {
    if (isEnabled(shape, row, start - distance)) return { row, col: start - distance };
    if (isEnabled(shape, row, start + distance)) return { row, col: start + distance };
  }
  return null;
}

/**
 * Where focus moves for `key`, starting at `from`. Returns null when the key
 * is not a grid key or there is nowhere to go (an edge, or only disabled
 * cells in that direction), in which case the caller leaves focus alone.
 */
export function nextGridPosition(
  key: string,
  from: GridPosition,
  shape: GridShape,
  modifiers: { ctrlKey?: boolean; metaKey?: boolean } = {}
): GridPosition | null {
  if (!isGridNavigationKey(key) || shape.length === 0) return null;
  const toGridEdge = Boolean(modifiers.ctrlKey || modifiers.metaKey);

  switch (key) {
    case "ArrowUp":
    case "ArrowDown": {
      const step = key === "ArrowUp" ? -1 : 1;
      for (let row = from.row + step; row >= 0 && row < shape.length; row += step) {
        const target = nearestInRow(shape, row, from.col);
        if (target) return target;
      }
      return null;
    }
    case "ArrowLeft":
    case "ArrowRight": {
      const step = key === "ArrowLeft" ? -1 : 1;
      const cells = shape[from.row] ?? [];
      for (let col = from.col + step; col >= 0 && col < cells.length; col += step) {
        if (cells[col]) return { row: from.row, col };
      }
      return null;
    }
    case "Home":
    case "End": {
      const fromEnd = key === "End";
      if (!toGridEdge) {
        const target = edgeOfRow(shape, from.row, fromEnd);
        return target && (target.row !== from.row || target.col !== from.col) ? target : null;
      }
      const rows = shape.map((_, index) => index);
      if (fromEnd) rows.reverse();
      for (const row of rows) {
        const target = edgeOfRow(shape, row, fromEnd);
        if (target) {
          return target.row !== from.row || target.col !== from.col ? target : null;
        }
      }
      return null;
    }
  }
}

/**
 * The position to keep as the grid's single tab stop after its rows change:
 * `current` when it is still an enabled cell, otherwise the nearest enabled
 * cell (same column, then the rows above, then below). Null for an empty grid.
 */
export function clampGridPosition(current: GridPosition, shape: GridShape): GridPosition | null {
  if (shape.length === 0) return null;
  const row = Math.min(Math.max(current.row, 0), shape.length - 1);
  const here = nearestInRow(shape, row, Math.max(current.col, 0));
  if (here) return here;
  for (let distance = 1; distance < shape.length; distance++) {
    const above = row - distance >= 0 ? nearestInRow(shape, row - distance, current.col) : null;
    if (above) return above;
    const below = row + distance < shape.length ? nearestInRow(shape, row + distance, current.col) : null;
    if (below) return below;
  }
  return null;
}
