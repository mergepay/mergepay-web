import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Dialog } from "./dialog";

describe("Dialog accessibility and keyboard navigation (#1010, #1016)", () => {
  it("sets role=dialog, aria-modal, aria-labelledby, and visible focus ring on close button", () => {
    render(
      <Dialog open onClose={vi.fn()} title="Split Expense" description="Enter split details">
        <button type="button">Save</button>
      </Dialog>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const labelledBy = dialog.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent("Split Expense");
    expect(dialog).not.toHaveAttribute("aria-label");
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent("Enter split details");

    const closeBtn = screen.getByRole("button", { name: "Close Split Expense" });
    expect(closeBtn.className).toContain("focus-visible:ring-2");
  });

  it("closes on Escape key when dismissible and restores focus to trigger", () => {
    function Wrapper() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Dialog
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Confirm Action">
            <button type="button">Action</button>
          </Dialog>
        </div>
      );
    }

    render(<Wrapper />);
    const trigger = screen.getByRole("button", { name: "Open Dialog" });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it("traps Tab and Shift+Tab inside the open dialog", () => {
    render(
      <Dialog open onClose={vi.fn()} title="Focus Trap">
        <input aria-label="First field" />
        <button type="button">Submit</button>
      </Dialog>
    );

    const closeBtn = screen.getByRole("button", { name: "Close Focus Trap" });
    const submitBtn = screen.getByRole("button", { name: "Submit" });

    submitBtn.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(submitBtn);
  });
});
