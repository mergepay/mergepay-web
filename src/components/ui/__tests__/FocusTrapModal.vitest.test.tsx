import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { FocusTrapModal } from "../FocusTrapModal";

describe("FocusTrapModal", () => {
  it("renders with role=dialog and aria-modal=true, and focuses inside", async () => {
    const onClose = vi.fn();
    const trigger = document.createElement("button");
    trigger.textContent = "Open";
    document.body.appendChild(trigger);
    trigger.focus();

    render(
      <FocusTrapModal open={true} onClose={onClose} title="Test Dialog">
        <button>First Button</button>
        <button>Second Button</button>
      </FocusTrapModal>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");

    await waitFor(() => {
      expect(screen.getByText("First Button")).toHaveFocus();
    });

    document.body.removeChild(trigger);
  });

  it("closes on Escape key press", () => {
    const onClose = vi.fn();
    render(
      <FocusTrapModal open={true} onClose={onClose} title="Test Dialog">
        <div>Content</div>
      </FocusTrapModal>
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
