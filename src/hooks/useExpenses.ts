import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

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
    onMutate: async (newExpense) => {
      const queryKey = ['expenses', newExpense.groupId].filter(Boolean);
      await queryClient.cancelQueries({ queryKey: ['expenses'] });

      const previousExpenses = queryClient.getQueryData(['expenses']);
      const previousGroupExpenses = newExpense.groupId ? queryClient.getQueryData(['expenses', newExpense.groupId]) : undefined;

      const optimisticExpense = {
        id: `opt-${Date.now()}`,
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
        shares: newExpense.splitBetween.map((userId) => ({
          id: `opt-share-${Math.random()}`,
          expenseId: `opt-${Date.now()}`,
          userId,
          shareAmount: String(newExpense.amount / newExpense.splitBetween.length),
          status: 'pending',
        })),
      };

      queryClient.setQueryData(['expenses'], (old: any) => {
        if (!old) return [optimisticExpense];
        if (Array.isArray(old)) return [optimisticExpense, ...old];
        if (old.expenses && Array.isArray(old.expenses)) {
          return { ...old, expenses: [optimisticExpense, ...old.expenses] };
        }
        return old;
      });

      if (newExpense.groupId) {
        queryClient.setQueryData(['expenses', newExpense.groupId], (old: any) => {
          if (!old) return [optimisticExpense];
          if (Array.isArray(old)) return [optimisticExpense, ...old];
          if (old.expenses && Array.isArray(old.expenses)) {
            return { ...old, expenses: [optimisticExpense, ...old.expenses] };
          }
          return old;
        });
      }

      return { previousExpenses, previousGroupExpenses, groupId: newExpense.groupId };
    },
    onError: (_err, newExpense, context) => {
      if (context?.previousExpenses !== undefined) {
        queryClient.setQueryData(['expenses'], context.previousExpenses);
      }
      if (context?.groupId && context?.previousGroupExpenses !== undefined) {
        queryClient.setQueryData(['expenses', context.groupId], context.previousGroupExpenses);
      }
      toast.error('Failed to create expense. Please try again.');
    },
    onSuccess: () => {
      toast.success('Expense created successfully!');
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['balances'] });
      if (variables?.groupId) {
        queryClient.invalidateQueries({ queryKey: ['expenses', variables.groupId] });
        queryClient.invalidateQueries({ queryKey: ['balances', variables.groupId] });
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
      if (!res.ok) throw new Error('Failed to settle balance');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['balances'] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      toast.success('Settlement recorded successfully!');
    },
    onError: () => {
      toast.error('Failed to process settlement. Please try again.');
    },
  });
}
