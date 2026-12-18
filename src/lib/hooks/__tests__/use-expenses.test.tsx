import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useCreateExpenseMutation, useDeleteExpenseMutation } from "../use-expenses";
import { api } from "../../api";
import { qk } from "../../queries";
import React from "react";

vi.mock("../../api", () => ({
  api: {
    createExpense: vi.fn(),
    deleteExpense: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
  },
}));

describe("Optimistic expense mutations", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    vi.clearAllMocks();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("optimistically inserts an expense on creation", async () => {
    const groupId = "group-1";
    const expensesKey = qk.expenses(groupId);

    queryClient.setQueryData(expensesKey, { expenses: [] });
    queryClient.setQueryData(["me"], { user: { id: "user-1", name: "Test User" } });

    vi.mocked(api.createExpense).mockImplementationOnce(async () => ({
      id: "exp-new",
      groupId,
      description: "Dinner",
      amount: "50",
      currency: "USD",
      paidById: "user-1",
      paidBy: { id: "user-1", name: "Test User" },
      splits: [],
      createdAt: new Date().toISOString(),
    } as any));

    const { result } = renderHook(() => useCreateExpenseMutation(groupId), { wrapper });

    result.current.mutate({
      description: "Dinner",
      amount: "50",
      currency: "USD",
      splitMode: "EQUAL",
      splits: [],
    });

    await waitFor(() => {
      const data = queryClient.getQueryData<{ expenses: any[] }>(expensesKey);
      expect(data?.expenses).toHaveLength(1);
      expect(data?.expenses[0].description).toBe("Dinner");
    });
  });

  it("optimistically removes an expense on deletion", async () => {
    const groupId = "group-1";
    const expensesKey = qk.expenses(groupId);

    const existingExpense = {
      id: "exp-1",
      groupId,
      description: "Lunch",
      amount: 20,
      currency: "USD",
      paidById: "user-1",
      paidBy: { id: "user-1", name: "Test User" },
      splits: [],
      createdAt: new Date().toISOString(),
    };

    queryClient.setQueryData(expensesKey, { expenses: [existingExpense] });

    vi.mocked(api.deleteExpense).mockImplementationOnce(async () => ({} as any));

    const { result } = renderHook(() => useDeleteExpenseMutation(groupId), { wrapper });

    result.current.mutate("exp-1");

    await waitFor(() => {
      const data = queryClient.getQueryData<{ expenses: any[] }>(expensesKey);
      expect(data?.expenses).toHaveLength(0);
    });
  });
});
