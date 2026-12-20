import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Dialog } from "../dialog";

describe("Dialog Keyboard Navigation and Accessibility", () => {
  it("renders with correct role and aria-modal attributes", () => {
    render(
      <Dialog open={true} onClose={() => {}} title="Test Dialog">
        <p>Content</p>
      </Dialog>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("closes on Escape key press when dismissible", () => {
    const handleClose = vi.fn();
    render(
      <Dialog open={true} onClose={handleClose} title="Test Dialog">
        <button>Action</button>
      </Dialog>
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });
});
