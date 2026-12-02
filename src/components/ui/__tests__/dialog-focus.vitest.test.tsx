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

  it("hides the page behind an open dialog from screen readers and restores it on close", async () => {
    function TestComponent() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <main data-testid="page">
            <button data-testid="trigger-btn" onClick={() => setOpen(true)}>
              Open Dialog
            </button>
            <p>Account balance</p>
          </main>
          <div data-testid="already-hidden" aria-hidden="true" />
          <Dialog open={open} onClose={() => setOpen(false)} title="Inert Dialog">
            <button data-testid="inside-btn">Inside</button>
          </Dialog>
        </div>
      );
    }

    render(<TestComponent />);
    const page = screen.getByTestId("page");
    const trigger = screen.getByTestId("trigger-btn");
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByTestId("inside-btn")).toHaveFocus();
    });

    // Background content is hidden from assistive technology and inert.
    expect(page).toHaveAttribute("aria-hidden", "true");
    expect(page).toHaveAttribute("inert");
    // The dialog itself stays exposed.
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveAttribute("aria-hidden");
    expect(dialog.closest("[aria-hidden='true']")).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    expect(page).not.toHaveAttribute("aria-hidden");
    expect(page).not.toHaveAttribute("inert");
    // Pre-existing state is left exactly as it was.
    expect(screen.getByTestId("already-hidden")).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps an outer dialog's background hidden while a stacked dialog closes", async () => {
    function Stacked() {
      const [inner, setInner] = React.useState(false);
      // Open the inner dialog after the outer one, as a user would.
      React.useEffect(() => setInner(true), []);
      return (
        <div>
          <main data-testid="page">Page</main>
          <Dialog open onClose={() => {}} title="Outer">
            <p data-testid="outer-body">Outer body</p>
            <Dialog open={inner} onClose={() => setInner(false)} title="Inner">
              <button>Inner action</button>
            </Dialog>
          </Dialog>
        </div>
      );
    }

    render(<Stacked />);
    const page = screen.getByTestId("page");
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /Inner/ })).toBeInTheDocument();
    });
    expect(page).toHaveAttribute("aria-hidden", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Inner/ })).toBeNull();
    });

    // The outer dialog is still open, so the page behind it stays hidden.
    expect(page).toHaveAttribute("aria-hidden", "true");
    expect(page).toHaveAttribute("inert");
  });
});
