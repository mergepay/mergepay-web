"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import type { Expense } from "@/lib/types";
import { toast } from 'sonner';
import { apiErrorFromResponse } from '@/lib/api';
import { notifySettlementMutationError } from '@/lib/settlementToasts';

interface ExpenseInput {
  description: string;
  amount: number;
  paidBy: string;
  splitBetween: string[];
  groupId?: string;
}

interface SettlementInput {
  from: string;
  to: string;
  amount: number;
  groupId?: string;
}

export function useCreateExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (newExpense: ExpenseInput) => {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newExpense),
      });
      if (!res.ok) throw new Error('Failed to create expense');
      return res.json();
    },
    onMutate: async (newExpense: ExpenseInput) => {
      const groupId = newExpense.groupId ?? 'default';
      const keys = [['expenses', groupId], ['expenses'], ['balances', groupId], ['balances']];
      
      await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));

      const previousExpenses = queryClient.getQueriesData({ queryKey: ['expenses'] });
      const previousBalances = queryClient.getQueryData(['balances', groupId]) ?? queryClient.getQueryData(['balances']);

      const optimisticId = crypto.randomUUID();
      const optimisticExpense = {
        id: `optimistic-expense-${optimisticId}`,
        groupId,
        title: newExpense.description,
        description: null,
        amount: String(newExpense.amount),
        assetCode: 'XLM',
        assetIssuer: null,
        payerUserId: newExpense.paidBy,
        splitType: 'equal',
        memo: null,
        receiptUrl: null,
        createdAt: new Date().toISOString(),
        isOptimistic: true,
        payer: {
          id: newExpense.paidBy,
          stellarPublicKey: '',
          displayName: 'You',
          avatarUrl: null,
          createdAt: new Date().toISOString(),
        },
        shares: (newExpense.splitBetween ?? []).map((userId: string) => ({
          id: `share-${Math.random()}`,
          expenseId: `optimistic-expense-${optimisticId}`,
          userId,
          amount: String(newExpense.amount / (newExpense.splitBetween.length || 1)),
          percentage: null,
          status: 'pending',
        })),
      };

      queryClient.setQueriesData({ queryKey: ['expenses'] }, (old: any) => {
        if (!old) return { expenses: [optimisticExpense] };
        if (Array.isArray(old.expenses)) {
          return { ...old, expenses: [optimisticExpense, ...old.expenses] };
        }
        if (Array.isArray(old.pages)) {
          return {
            ...old,
            pages: old.pages.map((page: any, idx: number) =>
              idx === 0
                ? { ...page, expenses: [optimisticExpense, ...(page.expenses || [])] }
                : page
            ),
          };
        }
        return old;
      });

      return { previousExpenses, previousBalances, groupId };
    },
    onSuccess: (data) => {
      toast.success('Expense created successfully!');
    },
    onError: (err, newExpense, context) => {
      if (context) {
        queryClient.setQueryData(['balances', context.groupId], context.previousBalances);
        queryClient.setQueryData(['balances'], context.previousBalances);
        if (context.previousExpenses) {
          for (const [queryKey, queryData] of context.previousExpenses) {
            queryClient.setQueryData(queryKey, queryData);
          }
        }
      }
      toast.error('Failed to create expense. Please try again.');
    },
    onSettled: (_data, _error, newExpense) => {
      const groupId = newExpense?.groupId;
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['balances'] });
      if (groupId) {
        queryClient.invalidateQueries({ queryKey: ['expenses', groupId] });
        queryClient.invalidateQueries({ queryKey: ['balances', groupId] });
      }
    },
  });
}

export function useSettleBalance() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (settlement: SettlementInput) => {
      const res = await fetch('/api/settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settlement),
      });
      // Carry the API's status and reason, so the toast can tell a refusal
      // from a dropped connection instead of one fixed sentence.
      if (!res.ok) throw await apiErrorFromResponse(res);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['balances'] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      toast.success('Settlement recorded successfully!');
    },
    onError: (err) => {
      notifySettlementMutationError(err);
    },
  });
}
export function useExpenses(groupId: string) {
  return useQuery({
    queryKey: ["groups", groupId, "expenses"],
    queryFn: () => apiFetch<Expense[]>(`/groups/${groupId}/expenses`),
    enabled: Boolean(groupId),
  });
}
