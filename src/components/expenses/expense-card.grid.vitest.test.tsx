import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ExpenseCard } from "./expense-card";
import type { Expense, User } from "@/lib/types";

vi.mock("@/hooks/useExpenseMutations", () => ({
  useUpdateExpenseMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/FiatEquivalent", () => ({
  FiatEquivalent: () => null,
  FiatInline: () => null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const user = (id: string, displayName: string): User => ({
  id,
  stellarPublicKey: `G${id.toUpperCase()}`,
  displayName,
  avatarUrl: null,
  createdAt: "2024-01-01T00:00:00.000Z",
});

const ALICE = user("me", "Alice");
const BOB = user("bob", "Bob");

const EXPENSE: Expense = {
  id: "exp-1",
  groupId: "g1",
  payerUserId: "me",
  payer: ALICE,
  title: "Groceries",
  description: null,
  amount: "10",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal",
  memo: null,
  receiptUrl: null,
  createdAt: "2024-05-01T00:00:00.000Z",
  shares: [
    { id: "s1", userId: "me", user: ALICE, shareAmount: "5", status: "settled" },
    { id: "s2", userId: "bob", user: BOB, shareAmount: "5", status: "pending" },
  ],
} as unknown as Expense;

function renderExpanded() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExpenseCard expense={EXPENSE} groupId="g1" currentUserId="me" members={[]} />
    </QueryClientProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: /expand expense/i }));
  return screen.getByRole("grid", { name: 'Shares of "Groceries"' });
}

describe("ExpenseCard share breakdown grid (#806)", () => {
  it("is an ARIA grid with named columns and one row per share", () => {
    const grid = renderExpanded();
    expect(grid).toHaveAttribute("aria-rowcount", "3");
    expect(grid).toHaveAttribute("aria-colcount", "3");
    expect(within(grid).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Member",
      "Share",
      "Status",
    ]);
    const rows = within(grid).getAllByTestId("expense-share");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getAllByRole("gridcell")).toHaveLength(3);
  });

  it("is a single tab stop and moves with the arrow keys", () => {
    const grid = renderExpanded();
    const cells = Array.from(grid.querySelectorAll<HTMLElement>("[data-grid-cell]"));
    expect(cells.filter((c) => c.getAttribute("tabindex") === "0")).toEqual([cells[0]]);

    act(() => cells[0]!.focus());
    fireEvent.keyDown(cells[0]!, { key: "ArrowRight" });
    expect(cells[1]).toHaveFocus();
    fireEvent.keyDown(cells[1]!, { key: "ArrowDown" });
    expect(cells[4]).toHaveFocus();
    fireEvent.keyDown(cells[4]!, { key: "End" });
    expect(cells[5]).toHaveFocus();
    expect(cells[5]).toHaveTextContent("pending");
    fireEvent.keyDown(cells[5]!, { key: "Home", ctrlKey: true });
    expect(cells[0]).toHaveFocus();
    expect(cells[0]).toHaveTextContent("Alice");
  });
});
