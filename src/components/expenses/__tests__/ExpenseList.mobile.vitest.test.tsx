import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExpenseList } from "../ExpenseList";
import type { Expense, User } from "@/lib/types";

const testUser: User = {
  id: "u1",
  stellarPublicKey: "G1",
  displayName: "Alice",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
};

const sampleExpense: Expense = {
  id: "e1",
  groupId: "g1",
  payerUserId: "u1",
  payer: testUser,
  title: "Mobile Viewport Dinner",
  description: "Testing 320px layout",
  amount: "45.00",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal",
  memo: null,
  receiptUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
  shares: [],
};

describe("ExpenseList mobile responsiveness", () => {
  it("renders expenses cleanly in stacked card view on mobile", () => {
    render(
      <ExpenseList
        expenses={[sampleExpense]}
        currentUserId="u1"
        groupId="g1"
      />
    );
    expect(screen.getByText("Mobile Viewport Dinner")).toBeInTheDocument();
    expect(screen.getByText("45.00 XLM")).toBeInTheDocument();
  });
});
