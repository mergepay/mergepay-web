import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CreateGroupDialog } from "../create-group-dialog";
import { dialogStack } from "@/lib/dialog";

// #1030: the dialog validates through React Hook Form + zodResolver with the
// shared `createGroupFormSchema`, and nothing invalid reaches the mutation.
const mutateAsync = vi.fn();
const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/queries", () => ({
  useCreateGroup: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function renderDialog(onClose = vi.fn()) {
  render(<CreateGroupDialog open onClose={onClose} />);
  return {
    name: screen.getByLabelText("Group name"),
    description: screen.getByLabelText("Description (optional)"),
    submit: screen.getByTestId("create-group-confirm"),
    onClose,
  };
}

describe("CreateGroupDialog validation (#1030)", () => {
  beforeEach(() => {
    dialogStack.clear();
    mutateAsync.mockReset();
    push.mockReset();
  });

  it("blocks an empty submit and shows the schema message inline", async () => {
    const { name, submit } = renderDialog();
    fireEvent.click(submit);
    expect(await screen.findByText("Group name must be at least 2 characters")).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAttribute("aria-describedby", "g-name-error");
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("validates the name when the field loses focus", async () => {
    const { name } = renderDialog();
    fireEvent.change(name, { target: { value: "x" } });
    fireEvent.blur(name);
    expect(await screen.findByRole("alert")).toHaveTextContent("at least 2 characters");
  });

  it("rejects a name over 60 characters", async () => {
    const { name, submit } = renderDialog();
    fireEvent.change(name, { target: { value: "a".repeat(61) } });
    fireEvent.click(submit);
    expect(await screen.findByText("Group name cannot exceed 60 characters")).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("submits trimmed values and drops a blank description", async () => {
    mutateAsync.mockResolvedValue({ group: { id: "g1" } });
    const { name, description, submit, onClose } = renderDialog();
    fireEvent.change(name, { target: { value: "  Lagos trip  " } });
    fireEvent.change(description, { target: { value: "   " } });
    fireEvent.click(submit);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ name: "Lagos trip", description: undefined }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/groups/g1"));
    expect(onClose).toHaveBeenCalled();
  });
});
