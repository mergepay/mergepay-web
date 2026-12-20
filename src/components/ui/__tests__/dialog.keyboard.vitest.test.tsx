import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Dialog } from "../dialog";
import { dialogStack } from "@/lib/dialog";

describe("Dialog accessibility and keyboard navigation (#540 / #722)", () => {
  beforeEach(() => {
    dialogStack.clear();
  });

  afterEach(() => {
    dialogStack.clear();
  });

  it("closes when Escape is pressed and dismissible is true", () => {
    const onClose = vi.fn();
    render(
      <Dialog open={true} onClose={onClose} title="Test Dialog">
        <button type="button">Action</button>
      </Dialog>
    );
    expect(screen.getByText("Test Dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("restores focus to the triggering element upon closing", async () => {
    function DialogWithTrigger() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Trigger
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Managed Dialog">
            <button type="button">Inside</button>
          </Dialog>
        </div>
      );
    }

    render(<DialogWithTrigger />);
    const trigger = screen.getByRole("button", { name: "Open Trigger" });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
