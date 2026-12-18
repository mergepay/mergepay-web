import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CreateGroupDialog } from "../create-group-dialog";
import { dialogStack } from "@/lib/dialog";

vi.mock("next/navigation", () => (
  {
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  }
));

describe("CreateGroupDialog accessibility and focus trapping (#722)", () => {
  beforeEach(() => {
    dialogStack.clear();
  });

  afterEach(() => {
    dialogStack.clear();
  });

  it("renders with dialog role, aria-modal, and aria-labelledby", async () => {
    render(<CreateGroupDialog open={true} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby");
  });

  it("invokes onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    render(<CreateGroupDialog open={true} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
