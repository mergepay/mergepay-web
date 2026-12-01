import * as React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Dialog } from "../dialog";

describe("Dialog Focus Trap and Accessibility", () => {
  it("focus moves to the first focusable element when dialog opens and returns to trigger on close", async () => {
    function TestComponent() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button data-testid="trigger-btn" onClick={() => setOpen(true)}>
            Open Dialog
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Test Dialog">
            <button data-testid="dialog-input">Inside Button</button>
          </Dialog>
        </div>
      );
    }

    render(<TestComponent />);

    const trigger = screen.getByTestId("trigger-btn");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByTestId("dialog-input")).toHaveFocus();
    });

    // Close via escape key
    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("Tab and Shift+Tab wrap focus strictly inside open dialog elements and Escape closes dialog", async () => {
    const handleClose = vi.fn();

    render(
      <Dialog open={true} onClose={handleClose} title="Trap Dialog">
        <button data-testid="btn-one">One</button>
        <button data-testid="btn-two">Two</button>
      </Dialog>
    );

    const btnOne = screen.getByTestId("btn-one");
    const btnTwo = screen.getByTestId("btn-two");

    await waitFor(() => {
      expect(btnOne).toHaveFocus();
    });

    const firstControl = screen.getByRole("button", { name: "Close Trap Dialog" });
    btnTwo.focus();
    fireEvent.keyDown(btnTwo, { key: "Tab" });
    expect(firstControl).toHaveFocus();
    fireEvent.keyDown(firstControl, { key: "Tab", shiftKey: true });
    expect(btnTwo).toHaveFocus();

    // Escape key triggers dismissal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(handleClose).toHaveBeenCalled();
  });
});
