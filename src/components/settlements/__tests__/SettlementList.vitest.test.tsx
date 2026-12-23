import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettlementList } from "../SettlementList";
import type { Settlement, User } from "@/lib/types";

const mockUser = (id: string, displayName: string): User => ({
  id,
  displayName,
  stellarPublicKey: "G...",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
});

describe("SettlementList memo rendering", () => {
  it("renders settlement with a valid memo code badge and copy button", () => {
    const settlements: Settlement[] = [
      {
        id: "s1",
        groupId: "g1",
        fromUserId: "u1",
        from: mockUser("u1", "Alice"),
        toUserId: "u2",
        to: mockUser("u2", "Bob"),
        amount: "10.00",
        assetCode: "XLM",
        assetIssuer: null,
        stellarTxHash: "abc123hash",
        status: "confirmed",
        memo: "MP:EXPENSE-99",
        expenseId: "e1",
        createdAt: "2026-03-01T00:00:00Z",
      },
    ];

    render(<SettlementList settlements={settlements} />);
    expect(screen.getByText("EXPENSE-99")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /copy full memo mp:expense-99/i })).toBeInTheDocument();
  });

  it("renders muted placeholder when memo is missing", () => {
    const settlements: Settlement[] = [
      {
        id: "s2",
        groupId: "g1",
        fromUserId: "u1",
        from: mockUser("u1", "Alice"),
        toUserId: "u2",
        to: mockUser("u2", "Bob"),
        amount: "5.00",
        assetCode: "XLM",
        assetIssuer: null,
        stellarTxHash: null,
        status: "confirmed",
        memo: "",
        expenseId: null,
        createdAt: "2026-03-01T00:00:00Z",
      },
    ];

    render(<SettlementList settlements={settlements} />);
    expect(screen.getByText("No memo")).toBeInTheDocument();
  });
});
