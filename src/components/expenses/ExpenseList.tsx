"use client";

/**
 * Searchable, filterable expense list (#356).
 *
 * Filter state can be owned by the caller (`filters` + `onFiltersChange`, e.g.
 * to mirror it into the URL or a query hook) or left to the list itself.
 * Either way the matching is done by the pure predicates in
 * `src/lib/expenseFilters.ts`, and a filter that matches nothing renders an
 * explicit empty state with a way back.
 */

import { useMemo, useState, useCallback, type ReactNode } from "react";
import { Receipt, SearchX } from "lucide-react";
import { Card, CardContent } from "../ui/card";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import { formatMoney } from "@/lib/format";
import { MonospaceAmount } from "@/components/ui/MonospaceAmount";
import { ExpenseFilterBar, type ActivityFilters } from "./ExpenseFilterBar";
import { countActiveExpenseFilters, filterExpenses, type ExpenseFilterValues } from "@/lib/expenseFilters";
import { formatTimestamp } from "@/lib/datetime";
import type { Expense } from "@/lib/types";

import { SkeletonBoundary, ExpenseListSkeleton } from "../ui/skeleton";

function useExpenseNavigation(expenses: Expense[]) {
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const length = expenses.length;

  const navigate = useCallback((delta: number) => {
    const newIndex = focusedIndex + delta;
    if (newIndex >= 0 && newIndex < length) {
      setFocusedIndex(newIndex);
    }
  }, [focusedIndex, length]);

  return { focusedIndex, navigate, setFocusedIndex };
}

export interface ExpenseListProps {
  expenses: Expense[];
  isPending?: boolean;
  className?: string;
  /** Controlled filter values. Omit to let the list manage its own. */
  filters?: ExpenseFilterValues;
  onFiltersChange?: (next: ExpenseFilterValues) => void;
  /** Hide the built-in bar, e.g. when the owner renders it elsewhere. */
  hideFilterBar?: boolean;
  /** Custom row renderer; defaults to a compact card. */
  renderExpense?: (expense: Expense) => ReactNode;
}

function DefaultExpenseRow({ expense }: { expense: Expense }) {
  const formatted = formatMoney(expense.amount, expense.assetCode);
  return (
    <Card>
      <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ink">{expense.title}</p>
          <p className="text-xs text-ink/60">{formatTimestamp(expense.createdAt)}</p>
        </div>
        <div className="shrink-0 text-right">
          <MonospaceAmount value={formatted} />
        </div>
      </CardContent>
    </Card>
  );
}

import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

export function ExpenseListWrapper(props: ExpenseListProps) {
  return (
    <ErrorBoundary>
      <ExpenseList {...props} />
    </ErrorBoundary>
  );
}

export function ExpenseList({
  expenses,
  className = "",
  filters: controlledFilters,
  onFiltersChange,
  hideFilterBar = false,
  renderExpense,
  isPending = false,
}: ExpenseListProps) {
  const [ownFilters, setOwnFilters] = useState<ExpenseFilterValues>({});
  const filters = controlledFilters ?? ownFilters;
  const setFilters = (next: ExpenseFilterValues) => {
    if (controlledFilters === undefined) setOwnFilters(next);
    onFiltersChange?.(next);
  };

  const all = useMemo(() => expenses ?? [], [expenses]);
  const visible = useMemo(() => filterExpenses(all, filters), [all, filters]);
  const assetCodes = useMemo(() => [...new Set(all.map((e) => e.assetCode))].sort(), [all]);
  const filtering = countActiveExpenseFilters(filters) > 0;
  const { focusedIndex, navigate, setFocusedIndex } = useExpenseNavigation(all);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          navigate(1);
          break;
        case "ArrowUp":
          e.preventDefault();
          navigate(-1);
          break;
        case "Home":
          e.preventDefault();
          setFocusedIndex(0);
          break;
        case "End":
          e.preventDefault();
          setFocusedIndex(all.length - 1);
          break;
      }
    },
    [navigate, setFocusedIndex, all.length]
  );

  if (all.length === 0 && !isPending) {
    return (
      <EmptyState
        className={className}
        icon={<Receipt className="h-7 w-7" aria-hidden="true" />}
        title="No expenses yet"
        description="Expenses added to this group will show up here."
      />
    );
  }

  return (
    <div className={`space-y-3 ${className}`} onKeyDown={handleKeyDown}>
      {!hideFilterBar && (
        <ExpenseFilterBar
          value={filters as ActivityFilters}
          onChange={(next) => setFilters(next)}
          label="Search and filter expenses"
          searchLabel="Search expenses"
          searchPlaceholder="Search title, memo, or person…"
          showParticipant={false}
          showStatus
          assetCodes={assetCodes}
          className="mb-4"
        />
      )}

      <SkeletonBoundary isPending={isPending} skeleton={<ExpenseListSkeleton rows={3} />}>
        {filtering && (
          <p className="text-xs font-bold text-ink/60" role="status" aria-live="polite">
            Showing {visible.length} of {all.length} expense{all.length === 1 ? "" : "s"}
          </p>
        )}

        {visible.length === 0 ? (
          <EmptyState
            icon={<SearchX className="h-7 w-7" aria-hidden="true" />}
            title="No matching expenses"
            description="Nothing matches these filters. Try a different keyword, currency, status, or date range."
            action={
              <Button variant="outline" size="sm" onClick={() => setFilters({})}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <ul
            role="listbox"
            aria-multiselectable="false"
            className="space-y-3"
            tabIndex={0}
          >
            {visible.map((expense, i) => (
              <li
                key={expense.id}
                role="option"
                aria-selected={focusedIndex === i ? "true" : "false"}
                tabIndex={focusedIndex === i ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    navigate(e.key === "ArrowDown" ? 1 : -1);
                  }
                }}
              >
                {renderExpense ? renderExpense(expense) : <DefaultExpenseRow expense={expense} />}
              </li>
            ))}
          </ul>
        )}
      </SkeletonBoundary>
    </div>
  );
}
