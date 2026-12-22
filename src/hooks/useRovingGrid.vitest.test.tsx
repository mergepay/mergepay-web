import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { gridCell, useRovingGrid } from "./useRovingGrid";

interface Row {
  id: string;
  name: string;
  disabledAmount?: boolean;
}

/** Name (read-only cell) | amount (text input) | status (read-only cell). */
function Grid({ rows }: { rows: Row[] }) {
  const { gridProps } = useRovingGrid<HTMLDivElement>();
  return (
    <>
      <button type="button">before</button>
      <div role="grid" aria-label="Split" {...gridProps}>
        <div role="row">
          <span role="columnheader">Name</span>
          <span role="columnheader">Amount</span>
          <span role="columnheader">Status</span>
        </div>
        {rows.map((row) => (
          <div role="row" key={row.id}>
            <span role="gridcell" {...gridCell}>
              {row.name}
            </span>
            <span role="gridcell">
              <input
                {...gridCell}
                aria-label={`${row.name} amount`}
                defaultValue="12.5"
                disabled={row.disabledAmount}
              />
            </span>
            <span role="gridcell" {...gridCell}>
              {row.name} status
            </span>
          </div>
        ))}
      </div>
      <button type="button">after</button>
    </>
  );
}

const cell = (name: string) => screen.getByRole("gridcell", { name });
const amount = (name: string) => screen.getByLabelText(`${name} amount`) as HTMLInputElement;
const press = (key: string, init: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(document.activeElement!, { key, bubbles: true, ...init });

const ROWS: Row[] = [
  { id: "a", name: "Ada" },
  { id: "b", name: "Ben" },
  { id: "c", name: "Cy" },
];

describe("useRovingGrid (#806)", () => {
  it("makes the whole grid a single tab stop", () => {
    render(<Grid rows={ROWS} />);
    const tabbable = Array.from(document.querySelectorAll<HTMLElement>("[data-grid-cell]")).filter(
      (el) => el.tabIndex === 0
    );
    expect(tabbable).toEqual([cell("Ada")]);
    expect(amount("Ben").tabIndex).toBe(-1);
    expect(cell("Cy status").tabIndex).toBe(-1);
  });

  it("moves with the arrow keys and carries the tab stop along", () => {
    render(<Grid rows={ROWS} />);
    cell("Ada").focus();

    press("ArrowDown");
    expect(cell("Ben")).toHaveFocus();
    press("ArrowRight");
    expect(amount("Ben")).toHaveFocus();
    expect(amount("Ben").tabIndex).toBe(0);
    expect(cell("Ada").tabIndex).toBe(-1);

    // Landing in a field selects it; → first collapses the selection, then
    // leaves from the end of the value.
    press("ArrowRight");
    expect(amount("Ben")).toHaveFocus();
    amount("Ben").setSelectionRange(4, 4);
    press("ArrowRight");
    expect(cell("Ben status")).toHaveFocus();

    press("ArrowUp");
    expect(cell("Ada status")).toHaveFocus();
  });

  it("Home/End and Ctrl+Home/End jump to the row and grid edges", () => {
    render(<Grid rows={ROWS} />);
    cell("Ben status").focus();
    press("Home");
    expect(cell("Ben")).toHaveFocus();
    press("End");
    expect(cell("Ben status")).toHaveFocus();
    press("Home", { ctrlKey: true });
    expect(cell("Ada")).toHaveFocus();
    press("End", { ctrlKey: true });
    expect(cell("Cy status")).toHaveFocus();
  });

  it("leaves ← and → to the caret inside a text field", () => {
    render(<Grid rows={ROWS} />);
    const field = amount("Ada");
    field.focus();
    field.setSelectionRange(2, 2);
    press("ArrowLeft");
    expect(field).toHaveFocus();
    field.setSelectionRange(0, 0);
    press("ArrowLeft");
    expect(cell("Ada")).toHaveFocus();
  });

  it("leaves Home/End to the caret inside a field unless Ctrl is held", () => {
    render(<Grid rows={ROWS} />);
    const field = amount("Ben");
    field.focus();
    field.setSelectionRange(2, 2);
    press("Home");
    expect(field).toHaveFocus();
    press("Home", { ctrlKey: true });
    expect(cell("Ada")).toHaveFocus();
  });

  it("skips disabled cells", () => {
    render(<Grid rows={[{ id: "a", name: "Ada", disabledAmount: true }, ROWS[1]!]} />);
    cell("Ada").focus();
    press("ArrowRight");
    expect(cell("Ada status")).toHaveFocus();
    press("ArrowDown");
    expect(cell("Ben status")).toHaveFocus();
  });

  it("does not move or prevent the key at an edge", () => {
    render(<Grid rows={ROWS} />);
    cell("Ada").focus();
    const notPrevented = press("ArrowUp");
    expect(notPrevented).toBe(true);
    expect(cell("Ada")).toHaveFocus();
  });

  it("follows a click: the clicked cell becomes the tab stop", () => {
    render(<Grid rows={ROWS} />);
    act(() => cell("Cy status").focus());
    expect(cell("Cy status").tabIndex).toBe(0);
    expect(cell("Ada").tabIndex).toBe(-1);
  });

  it("keeps focus in the grid when the focused row is removed", () => {
    function Removable() {
      const [rows, setRows] = useState(ROWS);
      return (
        <>
          <Grid rows={rows} />
          <button type="button" onClick={() => setRows((r) => r.filter((x) => x.id !== "c"))}>
            remove
          </button>
        </>
      );
    }
    render(<Removable />);
    cell("Cy status").focus();
    // Removing the row (as a delete action in the row would).
    act(() => {
      screen.getByRole("button", { name: "remove" }).click();
    });
    expect(screen.queryByRole("gridcell", { name: "Cy status" })).toBeNull();
    expect(cell("Ben status")).toHaveFocus();
    expect(cell("Ben status").tabIndex).toBe(0);
  });

  it("does not pull focus back when focus leaves and the grid re-renders mid-move", () => {
    // Clicking a button below the grid blurs the field first, leaving focus
    // on <body> for a moment; a re-render in that moment (a form library
    // marking the field touched) must not drag focus back into the grid.
    const { rerender } = render(<Grid rows={ROWS} />);
    const field = amount("Ada");
    field.focus();
    act(() => {
      field.blur();
      rerender(<Grid rows={[...ROWS]} />);
    });
    expect(document.activeElement).toBe(document.body);
    expect(field.getAttribute("tabindex")).toBe("0");
  });

  it("clamps the tab stop when rows are removed while focus is elsewhere", () => {
    const { rerender } = render(<Grid rows={ROWS} />);
    cell("Cy").focus();
    screen.getByRole("button", { name: "after" }).focus();
    rerender(<Grid rows={ROWS.slice(0, 2)} />);
    expect(cell("Ben").tabIndex).toBe(0);
    expect(screen.getByRole("button", { name: "after" })).toHaveFocus();
  });

  it("gives a newly added row's cells tabIndex -1", () => {
    const { rerender } = render(<Grid rows={ROWS.slice(0, 1)} />);
    rerender(<Grid rows={ROWS} />);
    expect(cell("Cy").tabIndex).toBe(-1);
    expect(amount("Cy").tabIndex).toBe(-1);
    expect(cell("Ada").tabIndex).toBe(0);
  });

  it("ignores Alt+arrow so browser and assistive-tech commands keep working", () => {
    render(<Grid rows={ROWS} />);
    cell("Ada").focus();
    press("ArrowDown", { altKey: true });
    expect(cell("Ada")).toHaveFocus();
  });
});
