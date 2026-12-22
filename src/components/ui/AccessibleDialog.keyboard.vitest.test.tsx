import React, { useState } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AccessibleDialog } from "./AccessibleDialog";
import { dialogStack } from "@/lib/dialog";

// #1024: AccessibleDialog (native <dialog>) traps Tab both ways, pulls escaped
// focus back, picks a deterministic initial focus, closes on Escape and
// returns focus to the trigger.
function Harness({ autofocusSecond = false }: { autofocusSecond?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Invite member</button>
      <button>Outside</button>
      <AccessibleDialog isOpen={open} onClose={() => setOpen(false)} title="Invite">
        <input aria-label="Address" />
        <button data-autofocus={autofocusSecond ? "" : undefined}>Send</button>
        <button onClick={() => setOpen(false)}>Cancel</button>
      </AccessibleDialog>
    </>
  );
}

describe("AccessibleDialog keyboard behaviour (#1024)", () => {
  beforeEach(() => {
    dialogStack.clear();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  function open(autofocusSecond = false) {
    render(<Harness autofocusSecond={autofocusSecond} />);
    const trigger = screen.getByRole("button", { name: "Invite member" });
    trigger.focus();
    fireEvent.click(trigger);
    return { trigger, dialog: screen.getByRole("dialog") };
  }

  it("focuses the first control on open, or the data-autofocus one", () => {
    open();
    expect(document.activeElement).toBe(screen.getByLabelText("Address"));
  });

  it("honours data-autofocus", () => {
    open(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Send" }));
  });

  it("wraps Tab from the last control and Shift+Tab from the first", () => {
    const { dialog } = open();
    const first = screen.getByLabelText("Address");
    const last = screen.getByRole("button", { name: "Cancel" });
    last.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("pulls focus that escapes the dialog back inside", () => {
    open();
    screen.getByRole("button", { name: "Outside" }).focus();
    expect(document.activeElement).toBe(screen.getByLabelText("Address"));
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const { trigger, dialog } = open();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
