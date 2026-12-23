import { useMutation, useQueryClient } from '@tanstack/react-query';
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
      await queryClient.cancelQueries({ queryKey: ['expenses'] });
      const previousExpenses = queryClient.getQueryData(['expenses']);

      const optimisticExpense = {
        id: 'temp-' + Date.now(),
        groupId: newExpense.groupId || 'default',
        title: newExpense.description,
        description: newExpense.description,
        amount: String(newExpense.amount),
        assetCode: 'XLM',
        assetIssuer: null,
        splitType: 'equal',
        memo: null,
        receiptUrl: null,
        createdAt: new Date().toISOString(),
        payerUserId: newExpense.paidBy,
        payer: { id: newExpense.paidBy, stellarPublicKey: '', displayName: 'You', avatarUrl: null, createdAt: new Date().toISOString() },
        shares: [],
      };

      queryClient.setQueryData(['expenses'], (old: any) => {
        if (!old) return [optimisticExpense];
        if (Array.isArray(old)) return [optimisticExpense, ...old];
        if (old.expenses && Array.isArray(old.expenses)) {
          return { ...old, expenses: [optimisticExpense, ...old.expenses] };
        }
        return [optimisticExpense];
      });

      return { previousExpenses };
    },
    onError: (_err, _newExpense, context: any) => {
      if (context?.previousExpenses) {
        queryClient.setQueryData(['expenses'], context.previousExpenses);
      }
      toast.error('Failed to create expense. Please try again.');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['balances'] });
    },
    onSuccess: () => {
      toast.success('Expense created successfully!');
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
