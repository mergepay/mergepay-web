import { describe, it, expect } from "vitest";
import { generateExpensesCsv, generateSettlementsCsv } from "../csv-export";

describe("CSV Export Utilities", () => {
  it("generates correct CSV for expenses with special characters", () => {
    const expenses = [
      {
        id: "1",
        title: "Dinner, Drinks & \"Fun\"",
        amount: 45.5,
        currency: "USD",
        paidBy: { name: "Alice Smith" },
        createdAt: "2023-10-01T12:00:00Z",
        category: "Food",
        txHash: "0x123",
      },
    ];

    const csv = generateExpensesCsv(expenses as any);
    expect(csv).toContain("ID,Title,Amount,Currency,Paid By,Category,Date,Transaction Hash");
    expect(csv).toContain('"Dinner, Drinks & ""Fun"""');
    expect(csv).toContain("Alice Smith");
  });

  it("generates correct CSV for settlements", () => {
    const settlements = [
      {
        id: "s1",
        amount: 20,
        currency: "USD",
        fromUser: { name: "Bob" },
        toUser: { name: "Alice" },
        createdAt: "2023-10-02T12:00:00Z",
        txHash: "0x456",
      },
    ];

    const csv = generateSettlementsCsv(settlements as any);
    expect(csv).toContain("ID,From,To,Amount,Currency,Date,Transaction Hash");
    expect(csv).toContain("Bob");
    expect(csv).toContain("Alice");
    expect(csv).toContain("20");
  });
});
