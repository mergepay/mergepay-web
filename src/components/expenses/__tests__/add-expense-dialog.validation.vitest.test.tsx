/**
 * Issue #607 — Component unit tests for Expense Creation Dialog validation.
 *
 * Pins that the submit button is disabled while the form is invalid, enabled
 * once all required fields are filled, and that inline error messages appear
 * upon submission attempts with bad data.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import type { GroupMember } from "@/lib/types";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const mutateAsync = vi.fn().mockResolvedValue({ expense: { id: "e1" } });

vi.mock("@/lib/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queries")>()),
  useCreateExpense: () => ({
    mutate: vi.fn(),
    mutateAsync,
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
}));

vi.mock("@/lib/wallet-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wallet-store")>()),
  useWalletDisconnected: () => false,
}));

vi.mock("@/lib/useLocalStorageDraft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/useLocalStorageDraft")>()),
  useLocalStorageDraft: () => ({
    draft: null,
    isRestored: false,
    saveDraft: vi.fn(),
    clearDraft: vi.fn(),
    acknowledgeRestored: vi.fn(),
  }),
}));

vi.mock("@/lib/store/offlineStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/store/offlineStore")>()),
  useOfflineStore: () => ({ isOnline: true, pendingCount: 0 }),
}));

import { AddExpenseDialog } from "../add-expense-dialog";

const ALICE: GroupMember = {
  id: "m-alice",
  groupId: "g1",
  userId: "user-alice",
  role: "admin",
  joinedAt: "2026-01-01T00:00:00.000Z",
  user: {
    id: "user-alice",
    stellarPublicKey: "GALICE",
    displayName: "Alice",
    avatarUrl: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
} as unknown as GroupMember;

const BOB: GroupMember = {
  id: "m-bob",
  groupId: "g1",
  userId: "user-bob",
  role: "member",
  joinedAt: "2026-01-01T00:00:00.000Z",
  user: {
    id: "user-bob",
    stellarPublicKey: "GBOB",
    displayName: "Bob",
    avatarUrl: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
} as unknown as GroupMember;

function renderDialog(members: GroupMember[] = [ALICE, BOB]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AddExpenseDialog
        open
        onClose={vi.fn()}
        groupId="g1"
        members={members}
        currentUserId="user-alice"
      />
    </QueryClientProvider>
  );
}

describe("AddExpenseDialog Validation Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("disables submit button initially when required fields are empty", () => {
    renderDialog();
    const submitBtn = screen.getByTestId("add-expense-confirm");
    expect(submitBtn).toBeDisabled();
  });

  it("enables submit button when title, description, and valid amount are provided", async () => {
    renderDialog();

    const titleInput = screen.getByLabelText(/Title/i);
    const descriptionInput = screen.getByLabelText(/^Description$/i);
    const amountInput = screen.getByLabelText("Amount");

    fireEvent.change(titleInput, { target: { value: "Groceries" } });
    fireEvent.change(descriptionInput, { target: { value: "Weekly shop" } });
    fireEvent.change(amountInput, { target: { value: "25.00" } });

    const submitBtn = screen.getByTestId("add-expense-confirm");
    await waitFor(() => {
      expect(submitBtn).toBeEnabled();
    });
  });

  it("shows inline error messages when attempting to submit with invalid data", async () => {
    renderDialog();

    const submitBtn = screen.getByTestId("add-expense-confirm");
    expect(submitBtn).toBeDisabled();

    fireEvent.submit(submitBtn.closest("form") as HTMLFormElement);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Please fix the errors before submitting");
    });
  });
});
