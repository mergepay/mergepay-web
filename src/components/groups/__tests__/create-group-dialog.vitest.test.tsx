import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CreateGroupDialog } from "../create-group-dialog";
import { dialogStack } from "@/lib/dialog";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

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
    render(
      <QueryClientProvider client={queryClient}>
        <CreateGroupDialog open={true} onClose={() => {}} />
      </QueryClientProvider>
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby");
  });

  it("invokes onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <CreateGroupDialog open={true} onClose={onClose} />
      </QueryClientProvider>
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
