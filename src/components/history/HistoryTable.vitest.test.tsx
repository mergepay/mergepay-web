import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HistoryTable } from "./HistoryTable";
import type { Expense, Settlement, User } from "@/lib/types";

vi.mock("@/lib/export", () => ({
  printReceipt: vi.fn(),
}));

const { printReceipt } = await import("@/lib/export");

const alice: User = {
  id: "u1",
  stellarPublicKey: "GALICE",
  displayName: "Alice",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
};

const bob: User = {
  id: "u2",
  stellarPublicKey: "GBOB",
  displayName: "Bob",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
};

const expense: Expense = {
  id: "e1",
  groupId: "g1",
  payerUserId: "u1",
  payer: alice,
  title: "Dinner",
  description: null,
  amount: "40.0000000",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal",
  memo: "Team dinner",
  receiptUrl: null,
  createdAt: "2026-06-15T12:00:00Z",
  shares: [],
};

const settlement: Settlement = {
  id: "s1",
  groupId: "g1",
  fromUserId: "u2",
  from: bob,
  toUserId: "u1",
  to: alice,
  amount: "20.0000000",
  assetCode: "USDC",
  assetIssuer: null,
  status: "confirmed",
  stellarTxHash: "a".repeat(64),
  memo: "MP:DINNER",
  expenseId: null,
  createdAt: "2026-06-16T10:00:00Z",
};

describe("HistoryTable (#1081)", () => {
  it("renders a semantic table with a caption, scoped column headers and row headers", () => {
    render(
      <HistoryTable
        caption="My transactions"
        items={[
          { type: "expense", item: expense },
          { type: "settlement", item: settlement },
        ]}
      />
    );

    const table = screen.getByRole("table", { name: "My transactions" });
    expect(table).toBeInTheDocument();
    expect(table.querySelector("caption")).toHaveTextContent("My transactions");
    expect(table.querySelector("thead")).not.toBeNull();
    expect(table.querySelector("tbody")).not.toBeNull();

    const columnHeaders = screen.getAllByRole("columnheader");
    expect(columnHeaders.length).toBeGreaterThanOrEqual(6);
    for (const header of columnHeaders) {
      expect(header).toHaveAttribute("scope", "col");
    }

    const rowHeaders = screen.getAllByRole("rowheader");
    expect(rowHeaders).toHaveLength(2);
    for (const header of rowHeaders) {
      expect(header).toHaveAttribute("scope", "row");
    }
    expect(rowHeaders[0]).toHaveTextContent("Dinner");
    expect(rowHeaders[0]).toHaveTextContent("Memo: Team dinner");
    expect(rowHeaders[1]).toHaveTextContent("Bob");
    expect(rowHeaders[1]).toHaveTextContent("Alice");
  });

  it("renders one body row per transaction", () => {
    render(
      <HistoryTable
        items={[
          { type: "expense", item: expense },
          { type: "settlement", item: settlement },
        ]}
      />
    );

    const bodyRows = within(screen.getByRole("table")).getAllByRole("row");
    // 1 header row + 2 body rows.
    expect(bodyRows).toHaveLength(3);
  });

  it("gives the icon-only print button a descriptive aria-label and keyboard focus styling", () => {
    render(
      <HistoryTable items={[{ type: "settlement", item: settlement }]} />
    );

    const printButton = screen.getByRole("button", {
      name: "Print receipt for the settlement from Bob to Alice",
    });
    expect(printButton).toBeInTheDocument();
    expect(printButton.className).toContain("focus-visible:ring");

    fireEvent.click(printButton);
    expect(printReceipt).toHaveBeenCalledWith(settlement);
  });

  it("keeps decorative icons hidden from assistive technology", () => {
    const { container } = render(
      <HistoryTable
        items={[
          { type: "expense", item: expense },
          { type: "settlement", item: settlement },
        ]}
      />
    );

    for (const icon of container.querySelectorAll("svg")) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
    }
  });
});
