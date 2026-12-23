import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { InviteDialog } from "../invite-dialog";
import { dialogStack } from "@/lib/dialog";

// #1034: invalid invite limits are caught inline and never reach the API.
const mutateAsync = vi.fn();
vi.mock("@/lib/queries", () => ({
  useCreateInvite: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

describe("InviteDialog validation (#1034)", () => {
  beforeEach(() => {
    dialogStack.clear();
    mutateAsync.mockReset();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  it("blocks a zero max-uses value with an inline, described error", async () => {
    render(<InviteDialog open onClose={vi.fn()} groupId="g1" />);
    const maxUses = screen.getByLabelText("Max uses");
    fireEvent.change(maxUses, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: /generate invite/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Max uses must be at least 1");
    expect(maxUses).toHaveAttribute("aria-invalid", "true");
    expect(maxUses).toHaveAttribute("aria-describedby", "i-max-error");
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("sends parsed numbers, and undefined for blank fields", async () => {
    mutateAsync.mockResolvedValue({ invite: { code: "ABC", url: "https://example.test/join/ABC" } });
    render(<InviteDialog open onClose={vi.fn()} groupId="g1" />);
    fireEvent.change(screen.getByLabelText("Max uses"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Expires in (hours)"), { target: { value: "48" } });
    fireEvent.click(screen.getByRole("button", { name: /generate invite/i }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ maxUses: undefined, expiresInHours: 48 }));
  });
});
