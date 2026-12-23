import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { useCreateExpense } from "../../../../src/hooks/useExpenses";
import { toast } from "sonner";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("useCreateExpense optimistic updates", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    vi.clearAllMocks();
    global.fetch = vi.fn();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  it("updates list optimistically on mutate and replaces with real data on success", async () => {
    queryClient.setQueryData(["expenses", "g1"], {
      expenses: [
        { id: "server-1", title: "Old Expense", amount: "10", groupId: "g1", shares: [] }
      ],
    });

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "server-2", title: "New Expense", amount: "20", groupId: "g1", shares: [] }),
    });

    const { result } = renderHook(() => useCreateExpense(), { wrapper });

    result.current.mutate({
      description: "New Expense",
      amount: 20,
      paidBy: "user-1",
      splitBetween: ["user-1"],
      groupId: "g1",
    });

    await waitFor(() => {
      const data: any = queryClient.getQueryData(["expenses", "g1"]);
      expect(data.expenses.some((e: any) => e.title === "New Expense")).toBe(true);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(toast.success).toHaveBeenCalledWith("Expense created successfully!");
  });

  it("rolls back optimistic entry and shows toast on failure", async () => {
    queryClient.setQueryData(["expenses", "g1"], {
      expenses: [
        { id: "server-1", title: "Old Expense", amount: "10", groupId: "g1", shares: [] }
      ],
    });

    (global.fetch as any).mockResolvedValueOnce({
      ok: false,
    });

    const { result } = renderHook(() => useCreateExpense(), { wrapper });

    result.current.mutate({
      description: "Failing Expense",
      amount: 30,
      paidBy: "user-1",
      splitBetween: ["user-1"],
      groupId: "g1",
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(toast.error).toHaveBeenCalledWith("Failed to create expense. Please try again.");
    
    const data: any = queryClient.getQueryData(["expenses", "g1"]);
    expect(data.expenses.some((e: any) => e.title === "Failing Expense")).toBe(false);
  });
});
