import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Dialog, DialogTrigger } from "../dialog";
import { dialogStack } from "@/lib/dialog";

describe("Neobrutalist Dialog Accessibility & Keyboard Navigation (#1003)", () => {
  beforeEach(() => {
    dialogStack.clear();
  });

  afterEach(() => {
    dialogStack.clear();
  });

  function ControlledDialogFixture() {
    const [open, setOpen] = React.useState(false);
    return (
      <div>
        <DialogTrigger
          open={open}
          dialogId="split-dialog"
          aria-label="Open split settings"
          onClick={() => setOpen(true)}
        >
          Open dialog
        </DialogTrigger>
        <Dialog
          id="split-dialog"
          open={open}
          onClose={() => setOpen(false)}
          title="Split Settings"
          description="Configure group split rules"
        >
          <button type="button" data-testid="action-first">
            First action
          </button>
          <button type="button" data-testid="action-last">
            Last action
          </button>
        </Dialog>
      </div>
    );
  }

  it("sets aria-expanded, aria-haspopup, aria-controls, and aria-label on trigger and close controls", () => {
    render(<ControlledDialogFixture />);

    const trigger = screen.getByRole("button", { name: "Open split settings" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "split-dialog");

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("id", "split-dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "Close Split Settings" })).toBeInTheDocument();
  });

  it("traps keyboard focus inside the dialog on Tab and Shift+Tab", async () => {
    render(<ControlledDialogFixture />);
    fireEvent.click(screen.getByRole("button", { name: "Open split settings" }));

    const first = screen.getByTestId("action-first");
    const last = screen.getByTestId("action-last");
    const closeBtn = screen.getByRole("button", { name: "Close Split Settings" });

    await waitFor(() => expect(document.activeElement).toBe(first));

    // Tab from last wraps to close button (first focusable in panel)
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from close button wraps back to last focusable control
    fireEvent.keyDown(closeBtn, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("closes on Escape and restores focus back to the trigger button", async () => {
    render(<ControlledDialogFixture />);

    const trigger = screen.getByRole("button", { name: "Open split settings" });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(trigger);
  });
});

