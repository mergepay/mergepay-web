import React, { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { ConfirmDialog } from "./confirm-dialog";
import { dialogStack } from "@/lib/dialog";

// #1018: the neobrutalist ConfirmDialog (built on the shared Dialog primitive)
// meets each keyboard criterion end to end, driven from a real trigger.
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Delete expense</button>
      <ConfirmDialog
        open={open}
        title="Delete expense?"
        description="This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

function focusables(dialog: HTMLElement) {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
  );
}

describe("ConfirmDialog keyboard behaviour (#1018)", () => {
  beforeEach(() => dialogStack.clear());

  it("moves focus in, traps Tab both ways, closes on Escape and restores focus", async () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Delete expense" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    // Focus lands inside the dialog on open.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    const items = focusables(dialog);
    expect(items.length).toBeGreaterThan(1);
    const first = items[0];
    const last = items[items.length - 1];

    // Tab from the last control wraps to the first.
    last.focus();
    fireEvent.keyDown(document.activeElement ?? document, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    // Shift+Tab from the first control wraps to the last.
    fireEvent.keyDown(document.activeElement ?? document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Escape closes and focus returns to the trigger.
    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
