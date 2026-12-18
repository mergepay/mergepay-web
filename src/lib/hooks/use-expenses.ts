"use client";

import {
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { useAuth } from "@/lib/auth-store";
import {
  buildOptimisticExpense,
  insertOptimisticExpense,
  removeOptimisticExpense,
  calculateOptimisticBalances,
} from "@/lib/optimistic";
import type {
  CreateExpenseRequest,
  Expense,
  User,
} from "@/lib/types";

function currentUser(me: { user?: User } | undefined): User | null {
  if (me?.user) return me.user;
  const authStore = useAuth.getState();
  if (authStore.user) return authStore.user;
  return null;
}

export function useCreateExpenseMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateExpenseRequest) => api.createExpense(groupId, data),
    onMutate: async (newExpenseRequest) => {
      const expensesKey = qk.expenses(groupId);
      const balancesKey = qk.balances(groupId);

      await queryClient.cancelQueries({ queryKey: expensesKey });
      await queryClient.cancelQueries({ queryKey: balancesKey });

      const previousExpenses = queryClient.getQueryData(expensesKey);
      const previousBalances = queryClient.getQueryData(balancesKey);

      const meQuery = queryClient.getQueryData<{ user?: User }>(["me"]);
      const payer = currentUser(meQuery);

      if (payer) {
        const optimisticExpense = buildOptimisticExpense({
          groupId,
          request: newExpenseRequest,
          payer,
        });

        queryClient.setQueryData(expensesKey, (old: { expenses?: Expense[] } | undefined) => {
          return insertOptimisticExpense(old, optimisticExpense);
        });

        queryClient.setQueryData(balancesKey, (old: any) => {
          return calculateOptimisticBalances(old, optimisticExpense, payer.id);
        });
      }

      return { previousExpenses, previousBalances };
    },
    onError: (err, variables, context) => {
      if (context) {
        if (context.previousExpenses !== undefined) {
          queryClient.setQueryData(qk.expenses(groupId), context.previousExpenses);
        }
        if (context.previousBalances !== undefined) {
          queryClient.setQueryData(qk.balances(groupId), context.previousBalances);
        }
      }
      toast.error(err instanceof Error ? err.message : "Failed to create expense");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.expenses(groupId) });
      queryClient.invalidateQueries({ queryKey: qk.balances(groupId) });
      queryClient.invalidateQueries({ queryKey: qk.activity(groupId) });
    },
  });
}

export function useDeleteExpenseMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (expenseId: string) => api.deleteExpense(groupId, expenseId),
    onMutate: async (expenseId) => {
      const expensesKey = qk.expenses(groupId);
      const balancesKey = qk.balances(groupId);

      await queryClient.cancelQueries({ queryKey: expensesKey });
      await queryClient.cancelQueries({ queryKey: balancesKey });

      const previousExpenses = queryClient.getQueryData(expensesKey);
      const previousBalances = queryClient.getQueryData(balancesKey);

      queryClient.setQueryData(expensesKey, (old: { expenses?: Expense[] } | undefined) => {
        return removeOptimisticExpense(old, expenseId);
      });

      return { previousExpenses, previousBalances };
    },
    onError: (err, variables, context) => {
      if (context) {
        if (context.previousExpenses !== undefined) {
          queryClient.setQueryData(qk.expenses(groupId), context.previousExpenses);
        }
        if (context.previousBalances !== undefined) {
          queryClient.setQueryData(qk.balances(groupId), context.previousBalances);
        }
      }
      toast.error(err instanceof Error ? err.message : "Failed to delete expense");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.expenses(groupId) });
      queryClient.invalidateQueries({ queryKey: qk.balances(groupId) });
      queryClient.invalidateQueries({ queryKey: qk.activity(groupId) });
    },
  });
}
