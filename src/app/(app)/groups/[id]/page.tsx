"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useGroup, useExpenses, useBalances, useSettlements } from "@/lib/queries";
import { useGroupStore } from "@/lib/group-store";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { WalletErrorBoundary } from "@/components/ui/WalletErrorBoundary";
import { GroupErrorBoundary } from "@/components/groups/GroupErrorBoundary";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/button";
import { Plus, Users, Receipt, ArrowLeft, SearchX, Download, QrCode, ScanLine } from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { motion } from "framer-motion";
import { CurrencyTicker } from "@/components/CurrencyTicker";
import { InviteMemberModal } from "@/components/groups/InviteMemberModal";
import { GroupQRCode } from "@/components/groups/GroupQRCode";
import { buildInviteLink } from "@/lib/inviteLink";
import { TrustlineBanner } from "@/components/wallet/TrustlineBanner";
import { BalancesPanel } from "@/components/balances/balances-panel";
import { ExpenseCard } from "@/components/expenses/expense-card";
import { GroupActivityFeed } from "@/components/groups/GroupActivityFeed";
import { GroupBudgetTracker } from "@/components/GroupBudgetTracker";
import { ExportGroupStatementButton } from "@/components/ExportGroupStatementButton";
import { hasExportableHistory } from "@/lib/utils/export";
import {
  LazyAddExpenseDialog,
  LazyExportGroupModal,
  LazyGroupQRScannerModal,
  LazyInviteMemberModal,
  LazyTreasuryView,
} from "@/components/lazy-modals";
import { useMountOnFirstOpen } from "@/components/ui/lazy-overlay";
import { MultiPayerOverview } from "@/components/groups/MultiPayerOverview";
import { GroupInviteModal } from "@/components/groups/GroupInviteModal";
import { ExpenseListFilters, type ExpenseFilterState } from "@/components/expenses/expense-list-filters";
import { filterExpenses } from "@/lib/expenseFilters";
import { sortExpenses } from "@/lib/group-filter-store";
import {
  BalanceSummarySkeleton,
  GroupHeaderSkeleton,
  ListSkeleton,
  SkeletonBoundary,
} from "@/components/ui/skeleton";
import type { Expense, GroupMember } from "@/lib/types";
import { useAuth } from "@/lib/auth-store";
import { scannedInvitePath } from "@/lib/inviteLink";
import { useShortcut } from "@/hooks/useShortcut";

export default function GroupDetailPage() {
  const params = useParams();
  const router = useRouter();
  const groupId = params.id as string;

  const groupQuery = useGroup(groupId);
  const expensesQuery = useExpenses(groupId);
  const balancesQuery = useBalances(groupId);
  const settlementsQuery = useSettlements(groupId);

  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  // "N" — add an expense to this group (#927).
  useShortcut("new-expense", () => setAddExpenseOpen(true));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareQrOpen, setShareQrOpen] = useState(false);
  const [scanQrOpen, setScanQrOpen] = useState(false);
  // Heavy dialogs are code-split (#887) and mounted on first open, so their
  // chunks download when used rather than with the page.
  const mountAddExpense = useMountOnFirstOpen(addExpenseOpen);
  const mountInvite = useMountOnFirstOpen(inviteOpen);
  const mountExport = useMountOnFirstOpen(exportOpen);
  const mountShareQr = useMountOnFirstOpen(shareQrOpen);
  const mountScanQr = useMountOnFirstOpen(scanQrOpen);
  const setSelectedGroup = useGroupStore((s) => s.setSelectedGroup);

  // The route is the source of truth for which group is active — mirror it into
  // the persisted store so the selection (and the recent-groups list) survives a
  // reload and is readable by views that don't carry the param, e.g. history (#494).
  useEffect(() => {
    if (groupId) setSelectedGroup(groupId);
  }, [groupId, setSelectedGroup]);

  const [filters, setFilters] = useState<ExpenseFilterState>({
    keyword: "",
    payer: "",
    status: "all",
    assetCode: "",
    fromDate: "",
    toDate: "",
    pageSize: 10,
    sortOrder: "newest",
  });
  const [page, setPage] = useState(1);

  const group = groupQuery.data?.group;
  const expenses: Expense[] = useMemo(() => expensesQuery.data?.expenses ?? [], [expensesQuery.data]);
  const balances = balancesQuery.data?.balances ?? [];
  const settlements = settlementsQuery.data?.settlements ?? [];
  const members: GroupMember[] = groupQuery.data?.members ?? [];
  const currentUserId = useAuth((state) => state.user?.id) ?? "";
  const isAdmin = true;
  const inviteUrl = typeof window !== "undefined" ? `${window.location.origin}/join/${group?.id ?? groupId}` : "";

  const onFilterChange = useCallback((next: ExpenseFilterState) => {
    setFilters(next);
    setPage(1);
  }, []);

  const filteredExpenses = useMemo(() => {
    const matched = filterExpenses(expenses, filters).filter(
      (expense) => !filters.payer || expense.payerUserId === filters.payer
    );
    return sortExpenses(matched, filters.sortOrder);
  }, [expenses, filters]);

  const pageCount = Math.max(1, Math.ceil(filteredExpenses.length / filters.pageSize));
  const visibleExpenses = filteredExpenses.slice((page - 1) * filters.pageSize, page * filters.pageSize);

  // Scanned QR content is untrusted input: only same-origin invite links or
  // bare invite codes resolve to an in-app path (#867).
  const handleScanResult = useCallback(
    (result: string) => {
      const path = scannedInvitePath(result, window.location.origin);
      if (path) {
        router.push(path);
      } else {
        toast.error(
          "That doesn't look like a MergePay invite. Ask for a fresh invite link or QR code."
        );
      }
    },
    [router]
  );

  return (
    <GroupErrorBoundary onReset={() => {
      groupQuery.refetch();
      expensesQuery.refetch();
      balancesQuery.refetch();
      settlementsQuery.refetch();
    }}>
      <div className="space-y-6 max-w-full box-border overflow-x-hidden px-2 sm:px-4 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/dashboard">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" /> Back to Dashboard
            </Button>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExportOpen(true)}
              disabled={!hasExportableHistory(expenses, settlements)}
              aria-label="Export group expense history"
              title={
                hasExportableHistory(expenses, settlements)
                  ? undefined
                  : "No expenses or settlements to export yet"
              }
            >
              <Download className="h-4 w-4 mr-1" aria-hidden="true" /> Export
            </Button>
            <ExportGroupStatementButton groupId={groupId} expenses={expenses} settlements={settlements} />
            <Button
              variant="outline"
              onClick={() => setShareQrOpen(true)}
              aria-label="Share group QR code"
              data-testid="group-share-qr"
            >
              <QrCode className="h-4 w-4 mr-1" aria-hidden /> Share QR
            </Button>
            <Button
              variant="outline"
              onClick={() => setScanQrOpen(true)}
              aria-label="Scan a group invite QR code"
              data-testid="group-scan-qr"
            >
              <ScanLine className="h-4 w-4 mr-1" aria-hidden /> Scan QR
            </Button>
            <Button variant="outline" onClick={() => setInviteOpen(true)}>
              <Users className="h-4 w-4 mr-1" /> Invite
            </Button>
            <Button
              onClick={() => setAddExpenseOpen(true)}
              aria-keyshortcuts="N"
              data-testid="group-add-expense"
            >
              <Plus className="h-4 w-4 mr-1" /> Add Expense
            </Button>
          </div>
        </div>

        <ErrorBoundary>
          {groupQuery.isPending ? (
            <div
              role="status"
              aria-busy="true"
              data-testid="group-header-skeleton"
            >
              <span className="sr-only">Loading group…</span>
              <GroupHeaderSkeleton />
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="rounded-2xl border-3 border-ink bg-paper p-6 shadow-brutal"
            >
              <h1 className="font-display text-2xl uppercase tracking-tight" data-testid="group-title">
                {group?.name ?? "Group"}
              </h1>
              {group?.description && (
                <p className="mt-1 text-sm text-ink/70">{group.description}</p>
              )}
            </motion.div>
          )}
        </ErrorBoundary>

        {/* Settling a non-native asset fails on-chain without a trustline,
            so warn here — before the user starts a settle — and let them
            add it without leaving the group */}
        {!group?.archived && (
          <WalletErrorBoundary>
            <TrustlineBanner />
          </WalletErrorBoundary>
        )}

        <ErrorBoundary>
          <CurrencyTicker />
        </ErrorBoundary>

        <ErrorBoundary>
          <SkeletonBoundary
            isPending={groupQuery.isPending}
            skeleton={<BalanceSummarySkeleton />}
          >
            <GroupBudgetTracker
              groupId={groupId}
              expenses={expenses}
              isAdmin={isAdmin}
            />
          </SkeletonBoundary>
        </ErrorBoundary>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <ErrorBoundary>
              <div className="space-y-4">
                <h2 className="font-display text-sm uppercase tracking-widest text-ink/60">
                  Expenses ({filteredExpenses.length}{filteredExpenses.length !== expenses.length ? ` of ${expenses.length}` : ""})
                </h2>

                <ExpenseListFilters groupId={groupId} expenses={expenses} members={members} onChange={onFilterChange} />

                {expensesQuery.isPending && (
                  <ListSkeleton rows={5} variant="expense" />
                )}
                {expensesQuery.isError && (
                  <div className="rounded-xl border-3 border-ink bg-flamingo-pale p-6 shadow-brutal-sm">
                    <div className="flex items-start gap-3">
                      <SearchX className="h-6 w-6 text-flamingo mt-0.5 flex-shrink-0" />
                      <div className="flex-1">
                        <h3 className="font-bold text-ink mb-1">Failed to load expenses</h3>
                        <p className="text-sm text-ink/70 mb-4">
                          There was a problem fetching the expense list. Please check your connection and try again.
                        </p>
                        <Button size="sm" onClick={() => expensesQuery.refetch()}>
                          Retry
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
                {!expensesQuery.isPending && !expensesQuery.isError && visibleExpenses.length === 0 && (
                  expenses.length === 0 ? (
                    <EmptyState
                      icon={<Receipt className="h-7 w-7" />}
                      title="No expenses yet"
                      description="Add the first expense to start splitting costs with this group."
                    />
                  ) : (
                    <EmptyState
                      icon={<SearchX className="h-7 w-7" />}
                      title="No matching expenses"
                      description={
                        filteredExpenses.length > 0
                          ? "No expenses on this page — go back a page."
                          : "Nothing matches these filters. Try a different keyword, currency, status, or date range, or clear the filters."
                      }
                    />
                  )
                )}
                {visibleExpenses.map((expense: Expense) => (
                  <motion.div
                    key={expense.id}
                    layout
                    initial={{ opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  >
                    <ErrorBoundary>
                      <ExpenseCard
                        expense={expense}
                        groupId={groupId}
                        currentUserId={currentUserId}
                        members={members}
                      />
                    </ErrorBoundary>
                  </motion.div>
                ))}
                {pageCount > 1 && (
                  <div className="flex items-center justify-center gap-3">
                    <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</Button>
                    <span className="text-xs font-bold">Page {page} of {pageCount}</span>
                    <Button size="sm" variant="outline" disabled={page === pageCount} onClick={() => setPage((current) => current + 1)}>Next</Button>
                  </div>
                )}
              </div>
            </ErrorBoundary>
          </div>

          <div className="space-y-6">
            <MultiPayerOverview expenses={expenses} />
            <ErrorBoundary>
              <GroupQRCode inviteUrl={inviteUrl} />
            </ErrorBoundary>
            {/* Settle and treasury actions talk to Freighter: a wallet crash
                there gets the wallet fallback (retry, reload) and leaves the
                rest of the group page usable (#1014). */}
            <WalletErrorBoundary
              onReset={() => {
                balancesQuery.refetch();
                settlementsQuery.refetch();
              }}
            >
              <BalancesPanel
                groupId={groupId}
                currentUserId={currentUserId}
              />
            </WalletErrorBoundary>

            {group?.treasuryEnabled && (
              <WalletErrorBoundary>
                <LazyTreasuryView
                  groupId={groupId}
                  treasuryEnabled={group.treasuryEnabled}
                  requiredSigners={group.treasuryRequiredSigners}
                  treasuryAccountPublicKey={group.treasuryAccountPublicKey}
                />
              </WalletErrorBoundary>
            )}

            <ErrorBoundary>
              <GroupActivityFeed groupId={groupId} polling={true} />
            </ErrorBoundary>
          </div>
        </div>

        {mountExport && (
          <LazyExportGroupModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            groupId={groupId}
            groupName={group?.name}
            expenses={expenses}
            settlements={settlements}
          />
        )}

        {mountAddExpense && (
          <LazyAddExpenseDialog
            open={addExpenseOpen}
            onClose={() => setAddExpenseOpen(false)}
            groupId={groupId}
            members={members}
            currentUserId={currentUserId}
          />
        )}

        {mountShareQr && (
          <GroupInviteModal
            open={shareQrOpen}
            onClose={() => setShareQrOpen(false)}
            groupId={groupId}
            groupName={group?.name}
          />
        )}

        {mountScanQr && (
          <LazyGroupQRScannerModal
            open={scanQrOpen}
            onClose={() => setScanQrOpen(false)}
            onScanResult={handleScanResult}
          />
        )}

        {mountInvite && (
          <LazyInviteMemberModal
            open={inviteOpen}
            onClose={() => setInviteOpen(false)}
            groupId={groupId}
            groupName={group?.name}
          />
        )}
      </div>
    </GroupErrorBoundary>
  );
}
