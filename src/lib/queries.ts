"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, getInviteByCode } from "./api";
import { ApiRequestError, handleApiError } from "./errorHandler";
import { toast } from "sonner";
import { isAmbiguousSubmissionError } from "./stellar/transactions";
import { useAuth } from "./auth-store";
import { telemetryErrorCode, track } from "./telemetry";
import type {
  BalancesResponse,
  BulkSettleRequest,
  ConfirmSettlementRequest,
  CreateExpenseRequest,
  CreateGroupRequest,
  CreateSettlementRequest,
  EnableTreasuryRequest,
  GroupActivityResponse,
  GroupDetail,
  InviteRequest,
  SettleExpenseRequest,
  TreasuryDepositRequest,
  TreasuryWithdrawRequest,
  UpdateMeRequest,
  Role,
} from "./types";
import type { ExpensesPage } from "./expenses";
import { shouldResetQueryCache } from "./queryState";
import {
  aggregateTreasury,
  type TreasuryAggregate,
  type TreasurySource,
} from "./treasury";
import { mergeHistoryPages, type AccumulatedHistory } from "./expenses";
import type { Expense, LedgerEntry, Settlement } from "./types";
import type { HistoryResponse, LedgerResponse, AnchorSessionStatus } from "./types";
import {
  ANCHOR_POLL_MAX_PERSISTENT_FAILURES,
  anchorPollInterval,
} from "./anchor-state";
import {
  createOptimisticExpenseEvent,
  calculateOptimisticActivityList,
} from "./activity";
import {
  appendPendingInvite,
  applyOptimisticSettlement,
  buildOptimisticExpense,
  buildPendingInvite,
  findExpenseInCaches,
  insertOptimisticExpense,
  patchOptimisticShareStatus,
  removeOptimisticExpense,
  replacePendingInvite,
  reverseOptimisticExpenseBalances,
} from "./optimistic";

export const qk = {
  me: ["me"] as const,
  groups: ["groups"] as const,
  group: (id: string) => ["groups", id] as const,
  expenses: (groupId: string) => ["groups", groupId, "expenses"] as const,
  balances: (groupId: string) => ["groups", groupId, "balances"] as const,
  ledger: (groupId: string) => ["groups", groupId, "ledger"] as const,
  activity: (groupId: string) => ["groups", groupId, "activity"] as const,
  settlement: (id: string) => ["settlement", id] as const,
  treasury: (groupId: string) => ["groups", groupId, "treasury"] as const,
  treasuryHistory: (groupId: string) =>
    ["groups", groupId, "treasury", "history"] as const,
  /**
   * Prefix for the cross-group treasury aggregate. The live key appends the
   * sorted group ids, so a treasury balance mutation invalidates this prefix
   * and every id variant with it.
   */
  treasuryAggregate: ["treasury", "aggregate"] as const,
  anchors: ["anchors"] as const,
  anchorSessions: ["anchors", "sessions"] as const,
  history: ["history"] as const,
  invite: (code: string) => ["invites", code] as const,
};

/**
 * Freshness window for data that only moves when *we* change it: the group
 * list, a group's roster, and treasury balances. Every mutation that can alter
 * one of them invalidates its key (see `expenseCacheKeys` / `groupCacheKeys`),
 * so the cache can be served for a full minute without risking a stale render
 * — and a burst of tab-focus or mount events stops turning into one HTTP call
 * per open group. Data a counterparty can move underneath us (the "settle up"
 * balances) deliberately stays at `staleTime: 0`.
 */
const MUTATION_DRIVEN_STALE_TIME_MS = 60_000;

/** Polling parameters for settlement status while pending/submitted. */
export const SETTLEMENT_POLL_INTERVAL_MS = 3_000;
/**
 * Consecutive failed polls tolerated before giving up. After this many
 * failed cycles (with `retry: false` per cycle), the polling hook returns
 * `false` from `refetchInterval` so the dialog handles the failure rather
 * than spinning the API indefinitely. Prevents infinite polling loops on
 * dead upstream endpoints.
 */
export const SETTLEMENT_POLL_MAX_PERSISTENT_FAILURES = 3;
/**
 * Longest a settlement is polled while the API keeps answering that it is
 * still pending. Stellar closes a ledger every few seconds, so a payment that
 * is still unconfirmed after this long needs the user's attention rather than
 * more silent polling (and a dialog that cannot be closed meanwhile).
 */
export const SETTLEMENT_POLL_MAX_DURATION_MS = 120_000;

/**
 * Returns the next poll delay (in ms) for a settlement-status query, or
 * `false` to stop polling once the response reached a terminal state.
 * Exported separately so the stop behavior is unit-testable.
 *
 * The function short-circuits to `false` in these situations:
 *  - the latest response status is terminal (`confirmed` / `failed`),
 *  - no data has ever loaded and failures have piled up,
 *  - polling has run for {@link SETTLEMENT_POLL_MAX_DURATION_MS} (`timedOut`), or
 *  - the calling site passes nothing (defensive default).
 */
export function settlementPollInterval(query: {
  state: {
    data?: { status?: string };
  };
  failureCount?: number;
  timedOut?: boolean;
}): number | false {
  const status = query.state.data?.status;
  if (status === "confirmed" || status === "failed") return false;
  if (query.timedOut) return false;

  // Bound load on a broken upstream. With `retry: false`, each failed
  // refetch increments `failureCount` by 1; stopping after the cap keeps
  // the dialog from hammering the endpoint forever.
  const failures = query.failureCount ?? 0;
  if (failures >= SETTLEMENT_POLL_MAX_PERSISTENT_FAILURES) return false;

  return SETTLEMENT_POLL_INTERVAL_MS;
}

/** Pure guard for the expense form: block re-entry while submitting. */
export function shouldBlockExpenseSubmit(args: {
  isPending: boolean;
  submitting: boolean;
}): boolean {
  return args.isPending || args.submitting;
}

export function useMe() {
  const token = useAuth((s) => s.token);
  return useQuery({
    queryKey: qk.me,
    queryFn: api.me,
    enabled: Boolean(token),
    // Profile data barely changes and is refreshed by `useUpdateMe`
    // invalidation, so it can stay fresh longer than list data.
    staleTime: 60_000,
  });
}

/**
 * Session-scoped queries.
 *
 * Group data is only ever fetched while a session exists. Without this gate a
 * logged-out render still issues the request and briefly parks another
 * wallet's groups in the cache.
 */
function useSessionEnabled() {
  return Boolean(useAuth((s) => s.token));
}

export function useGroups() {
  return useQuery({
    queryKey: qk.groups,
    queryFn: api.listGroups,
    enabled: useSessionEnabled(),
    // Rows carry `memberCount`, `yourNet` and *your* role; the create/join/
    // leave/role mutations below all invalidate this key exactly, so reads can
    // be served from cache for a minute.
    staleTime: MUTATION_DRIVEN_STALE_TIME_MS,
  });
}

export function useGroup(id: string) {
  return useQuery({
    queryKey: qk.group(id),
    queryFn: () => api.getGroup(id),
    enabled: useSessionEnabled() && Boolean(id),
    // The roster only changes through this client's own member mutations,
    // which invalidate the group prefix.
    staleTime: MUTATION_DRIVEN_STALE_TIME_MS,
  });
}

export function useInviteByCode(code: string | null) {
  const code_ = code ?? "";
  return useQuery({
    queryKey: qk.invite(code_),
    queryFn: () => getInviteByCode(code_),
    enabled: Boolean(code),
    retry: false,
    staleTime: 60_000,
  });
}

export function useExpenses(groupId?: string) {
  // Uses the global default staleTime (30s, see src/lib/queryClient.ts):
  // list data is shown from cache instantly and revalidated in the
  // background (stale-while-revalidate), while expense mutations still
  // force a refetch through `invalidateQueries`.
  return useQuery({
    queryKey: qk.expenses(groupId ?? "_"),
    queryFn: () => api.listExpenses(groupId as string),
    staleTime: 30_000,
    enabled: useSessionEnabled() && Boolean(groupId),
  });
}

/**
 * Cursor-paginated expense list backed by GET /api/expenses.
 *
 * Use this for groups with many expenses — pulling the full list in
 * one request is slow and burns memory. The first call uses
 * `options.limit` (default 20, max 100); each subsequent page uses
 * the `nextCursor` returned by the server.
 */
export function useInfiniteExpenses(
  groupId: string,
  options: { limit?: number; cursor?: string } = {}
) {
  return useInfiniteQuery({
    // The group id is the first segment of the key, so switching groups
    // reads a different cache entry rather than appending pages onto the
    // previous group's list. Signing out calls `queryClient.clear()`
    // (see `useAuth`), which drops these entries entirely.
    queryKey: [
      ...qk.expenses(groupId),
      "page",
      options.limit ?? 20,
      options.cursor ?? null,
    ],
    enabled: Boolean(groupId),
    queryFn: ({ pageParam }) =>
      api.listExpensesPage(groupId, {
        limit: options.limit,
        cursor: pageParam as string | undefined,
      }),
    // Forward any caller-provided starting cursor through React
    // Query's page machinery so the first request carries it.
    initialPageParam: options.cursor as string | undefined,
    getNextPageParam: (lastPage: ExpensesPage) =>
      lastPage.nextCursor ?? undefined,
    // Global default staleTime (30s) — see useExpenses above.
  });
}

export function useBalances(groupId: string) {
  return useQuery({
    queryKey: qk.balances(groupId),
    queryFn: () => api.getBalances(groupId),
    // Balances must never be served stale: they back the "settle up"
    // amounts a user signs on-chain. Always revalidate on mount/focus
    // (in addition to the invalidation that follows every settlement).
    staleTime: 0,
    enabled: useSessionEnabled() && Boolean(groupId),
  });
}

export function useLedger(groupId: string) {
  return useQuery({
    queryKey: qk.ledger(groupId),
    queryFn: () => api.getLedger(groupId),
  });
}

/**
 * Group-scoped settlement entries, derived from the group ledger.
 *
 * Keeps only the settlement entries of a group's ledger so callers can
 * render or export just the settlements without re-shaping the feed.
 */
export function useSettlements(groupId?: string) {
  return useQuery({
    queryKey: qk.ledger(groupId ?? "_"),
    queryFn: () => api.getLedger(groupId as string),
    enabled: Boolean(groupId),
    select: (data: LedgerResponse) => ({
      settlements: data.entries
        .filter((entry) => entry.type === "settlement")
        .map((entry) => entry.settlement),
    }),
  });
}

/**
 * Cursor-paginated ledger backed by GET /groups/:id/ledger.
 *
 * Use this for groups with many entries — loading the full dataset
 * at once is slow and burns memory. The first call uses
 * `options.limit` (default 20); each subsequent page uses the
 * `nextCursor` returned by the server.
 */
export function useInfiniteLedger(
  groupId: string,
  options: { limit?: number } = {}
) {
  return useInfiniteQuery({
    queryKey: [...qk.ledger(groupId), "page", options.limit ?? 20],
    queryFn: ({ pageParam }) =>
      api.getLedger(groupId, {
        limit: options.limit,
        cursor: pageParam as string | undefined,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}

export function useTreasuryInfo(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.treasury(groupId),
    queryFn: () => api.treasuryInfo(groupId),
    enabled,
    // Deposits and withdrawals invalidate this key (see `useTreasuryDeposit` /
    // `useTreasuryWithdraw`), so the cached balance is never the one the user
    // last acted on.
    staleTime: MUTATION_DRIVEN_STALE_TIME_MS,
  });
}

export function useTreasuryHistory(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.treasuryHistory(groupId),
    queryFn: () => api.treasuryHistory(groupId),
    enabled,
    staleTime: MUTATION_DRIVEN_STALE_TIME_MS,
  });
}

/**
 * Aggregate treasury balances across every group the user belongs to that has
 * a treasury enabled, summed per asset code (#392).
 *
 * Each enabled treasury is fetched in parallel with {@link useQueries} so the
 * widget gets a single, collective picture. Loading state reflects at least
 * one request still in flight; a failure in one treasury does not blank the
 * whole aggregate (the healthy results still render).
 */
export function useTreasuryAggregate(
  groups: { id: string; name: string; treasuryEnabled: boolean }[] = []
): {
  data: TreasuryAggregate | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
} {
  const sessionEnabled = useSessionEnabled();
  const enabled = groups.filter((g) => g.treasuryEnabled);
  const ids = enabled.map((g) => g.id).sort();

  const query = useQuery({
    // Prefix lives in `qk` so treasury mutations can invalidate every cached
    // id variant along with it.
    queryKey: [...qk.treasuryAggregate, ids],
    queryFn: async (): Promise<TreasuryAggregate> => {
      const results = await Promise.allSettled(
        enabled.map((g) => api.treasuryInfo(g.id))
      );
      const sources: TreasurySource[] = enabled.map((g, i) => ({
        groupId: g.id,
        groupName: g.name,
        balances:
          results[i].status === "fulfilled" ? (results[i].value.balances ?? []) : [],
      }));
      return aggregateTreasury(sources);
    },
    enabled: sessionEnabled && enabled.length > 0,
    // This queryFn is one HTTP call per treasury-enabled group, so letting it
    // go stale on every mount/focus is the most expensive default in the app.
    // Deposits and withdrawals invalidate the prefix instead.
    staleTime: MUTATION_DRIVEN_STALE_TIME_MS,
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}

export function useAnchors() {
  return useQuery({ queryKey: qk.anchors, queryFn: api.listAnchors });
}

export function useAnchorSessions() {
  return useQuery({
    queryKey: qk.anchorSessions,
    queryFn: api.anchorSessions,
    refetchInterval: 15_000,
  });
}

export function useAnchorSession(sessionId: string | null) {
  const failureCount = useRef(0);
  const [pollingStalled, setPollingStalled] = useState(false);

  const query = useQuery({
    queryKey: ["anchors", "session", sessionId],
    queryFn: () => api.anchorSession(sessionId as string),
    enabled: Boolean(sessionId),
    refetchInterval: (q) =>
      anchorPollInterval({
        state: {
          data: q.state.data?.session as { status?: AnchorSessionStatus } | undefined,
        },
        failureCount: failureCount.current,
      }),
    refetchIntervalInBackground: false,
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (query.isError) {
      failureCount.current += 1;
      if (failureCount.current >= ANCHOR_POLL_MAX_PERSISTENT_FAILURES) {
        setPollingStalled(true);
      }
    } else if (query.isSuccess) {
      failureCount.current = 0;
      setPollingStalled(false);
    }
  }, [query.isError, query.isSuccess, query.errorUpdatedAt, query.dataUpdatedAt]);

  return { ...query, pollingStalled };
}

export function useInfiniteHistory(options: { limit?: number } = {}) {
  return useInfiniteQuery({
    queryKey: [...qk.history, "page", options.limit ?? 20],
    queryFn: ({ pageParam }) =>
      api.history({
        limit: options.limit,
        cursor: pageParam as string | undefined,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}

/**
 * Pure utility: merge all loaded history pages into a single accumulated
 * view, deduplicating by id across pages.
 */
export function accumulateHistoryPages(
  pages: HistoryResponse[] | undefined
): AccumulatedHistory {
  if (!pages) return { expenses: [], settlements: [] };
  return pages.reduce(
    (acc, page) =>
      mergeHistoryPages(acc, {
        expenses: page.expenses,
        settlements: page.settlements,
      }),
    { expenses: [] as Expense[], settlements: [] as Settlement[] }
  );
}

/**
 * Pure utility: merge all loaded ledger pages into a single accumulated
 * array, deduplicating by entry position.
 */
export function accumulateLedgerPages(
  pages: LedgerResponse[] | undefined
): LedgerEntry[] {
  if (!pages) return [];
  const seen = new Set<string>();
  return pages.flatMap((page) =>
    page.entries.filter((entry) => {
      // Use the embedded id for stable deduplication across pages.
      const id =
        entry.type === "expense"
          ? entry.expense.id
          : entry.type === "settlement"
            ? entry.settlement.id
            : entry.treasuryTransaction.id;
      const key = `${entry.type}-${id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  );
}

/**
 * Poll a single settlement's status until it reaches a terminal state
 * (confirmed or failed). Bounded interval, capped failures, automatic
 * unmount cleanup via React Query.
 *
 * Consumers should pass `enabled` so polling only runs while the dialog
 * is open and the settlement is non-terminal.
 *
 * React Query v5's `Query` type doesn't expose a stable `failureCount`
 * property, so we track consecutive poll failures locally in a ref and
 * pass the value into the (unit-testable) `settlementPollInterval` helper.
 */
export function useSettlementStatus(
  settlementId: string | null,
  enabled = true,
  groupId?: string
) {
  const failureCount = useRef(0);
  const terminalSettlementId = useRef<string | null>(null);
  const [pollingStalled, setPollingStalled] = useState(false);
  const [pollingTimedOut, setPollingTimedOut] = useState(false);
  // Bumped by `restartPolling` so the deadline effect below starts a new window.
  const [pollWindow, setPollWindow] = useState(0);
  const timedOutRef = useRef(false);
  const invalidate = useInvalidator();

  const query = useQuery({
    queryKey: settlementId ? qk.settlement(settlementId) : ["settlement", "_"],
    queryFn: () =>
      api.getSettlement(settlementId as string).then((r) => r.settlement),
    enabled: Boolean(settlementId) && enabled,
    refetchInterval: (q) =>
      settlementPollInterval({
        state: { data: q.state.data as { status?: string } | undefined },
        failureCount: failureCount.current,
        timedOut: timedOutRef.current,
      }),
    refetchIntervalInBackground: false,
    // Cadence is handled by the polling interval — retrying on transient
    // failures compounds with the interval and amplifies load. Validation
    // errors (status 200, code "invalid_response") don't bypass the
    // provider retry gate, so we explicitly disable retries here and let
    // the next tick drive recovery.
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (
      !groupId ||
      !settlementId ||
      (query.data?.status !== "confirmed" && query.data?.status !== "failed") ||
      terminalSettlementId.current === settlementId
    ) {
      return;
    }
    terminalSettlementId.current = settlementId;
    void invalidate([
      ...expenseCacheKeys(groupId),
      qk.activity(groupId),
      qk.history,
    ]);
  }, [groupId, settlementId, query.data?.status, invalidate]);

  // Track consecutive failed poll cycles so the polling callback can
  // eventually return `false` once the cap is exceeded. `errorUpdatedAt`
  // / `dataUpdatedAt` change whenever the underlying query state moves
  // between error / success, so they're the right signal sources.
  //
  // Once the cap is hit, `refetchInterval` freezes at `false` and no more
  // ticks fire — nothing else would ever flip `pollingStalled` back off,
  // so callers need this flag to offer a manual "check status" retry
  // instead of leaving the UI spinning on a dead poll forever.
  useEffect(() => {
    if (query.isError) {
      failureCount.current += 1;
      if (failureCount.current >= SETTLEMENT_POLL_MAX_PERSISTENT_FAILURES) {
        setPollingStalled(true);
      }
    } else if (query.isSuccess) {
      failureCount.current = 0;
      setPollingStalled(false);
    }
  }, [query.isError, query.isSuccess, query.errorUpdatedAt, query.dataUpdatedAt]);

  // Give up polling after SETTLEMENT_POLL_MAX_DURATION_MS even if every poll
  // succeeds and the API keeps saying "pending". The window starts when polling
  // is enabled for a settlement and is cleared when it ends (a terminal status
  // flips `enabled` off) or the component unmounts.
  useEffect(() => {
    timedOutRef.current = false;
    setPollingTimedOut(false);
    if (!settlementId || !enabled) return;
    const timer = setTimeout(() => {
      timedOutRef.current = true;
      setPollingTimedOut(true);
    }, SETTLEMENT_POLL_MAX_DURATION_MS);
    return () => clearTimeout(timer);
  }, [settlementId, enabled, pollWindow]);

  /**
   * Start a fresh polling window after the user asked to check again. Pair it
   * with `refetch()`: the refetch answers now, and polling resumes from there.
   */
  const restartPolling = useCallback(() => {
    failureCount.current = 0;
    // Cleared here as well as by the effect: a refetch that settles before React
    // commits would otherwise re-read the interval while the old window still reads "over".
    timedOutRef.current = false;
    setPollingStalled(false);
    setPollingTimedOut(false);
    setPollWindow((n) => n + 1);
  }, []);

  return { ...query, pollingStalled, pollingTimedOut, restartPolling };
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * A query key to invalidate. React Query matches keys by prefix, so
 * `exact` is available for keys that are a prefix of unrelated keys —
 * `qk.groups` (`["groups"]`) otherwise sweeps every group-scoped query.
 */
export type InvalidationTarget =
  | readonly unknown[]
  | { queryKey: readonly unknown[]; exact?: boolean };

/** Normalise an `InvalidationTarget` into React Query filters. */
export function invalidationFilters(target: InvalidationTarget): {
  queryKey: readonly unknown[];
  exact?: boolean;
} {
  return "queryKey" in target ? target : { queryKey: target };
}

/**
 * Refresh everything a settlement changes in one group: expenses, balances,
 * ledger, the group list row, the activity feed and history. For callers that
 * learn the outcome without going through `useSettlementStatus` — the settle
 * dialog's Horizon fallback (#814) — so the page catches up with the chain.
 */
export function useSettlementCacheRefresh(groupId: string) {
  const invalidate = useInvalidator();
  return useCallback(
    () => invalidate([...expenseCacheKeys(groupId), qk.activity(groupId), qk.history]),
    // `invalidate` is rebuilt each render; it only closes over the stable client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groupId]
  );
}

export function useInvalidator() {
  const qc = useQueryClient();
  return (targets: readonly InvalidationTarget[]) =>
    Promise.all(targets.map((t) => qc.invalidateQueries(invalidationFilters(t))));
}

/**
 * The queries whose data an expense mutation can change: the group's
 * expense list (including its paginated variants, matched by prefix), the
 * group's balances and ledger, and the group list whose `yourNet` totals
 * are derived from them.
 *
 * The group list is invalidated exactly: `["groups"]` is a prefix of every
 * per-group key, so a non-exact match would refetch unrelated groups.
 */
export function expenseCacheKeys(groupId: string): InvalidationTarget[] {
  return [
    qk.expenses(groupId),
    qk.balances(groupId),
    qk.ledger(groupId),
    { queryKey: qk.groups, exact: true },
  ];
}

/**
 * The queries a change to one group's own state can invalidate: that group's
 * subtree plus the group list row.
 *
 * `qk.group(groupId)` is a prefix, so the single entry reaches the group's
 * expenses, balances, ledger, activity and treasury caches — all of which
 * render the roster, and a member leaving changes who appears in the
 * simplified settlement suggestions. The list is matched exactly: its rows
 * carry `memberCount`, `yourNet` and *your* role, and `["groups"]` is
 * otherwise a prefix of every other group's cached data.
 */
export function groupCacheKeys(groupId: string): InvalidationTarget[] {
  return [qk.group(groupId), { queryKey: qk.groups, exact: true }];
}

/**
 * The caches holding treasury money: the group's own balance and history, plus
 * the dashboard aggregate the same deposit moves.
 */
function treasuryCacheKeys(groupId: string): InvalidationTarget[] {
  return [qk.treasury(groupId), qk.treasuryHistory(groupId), qk.treasuryAggregate];
}

export function useCreateGroup() {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (data: CreateGroupRequest) => api.createGroup(data),
    // Exact, everywhere the list is invalidated: `["groups"]` is a prefix of
    // every per-group key, so a loose match refetches all a user's groups.
    onSuccess: (_data, vars) => {
      // The group's name and description are user content; only whether a
      // description was given is recorded.
      track("group_created", { hasDescription: Boolean(vars.description?.trim()) });
      return invalidate([{ queryKey: qk.groups, exact: true }]);
    },
    onError: (err) => track("group_create_failed", { errorCode: telemetryErrorCode(err) }),
  });
}

export function useJoinGroup() {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (code: string) => api.joinGroup(code),
    onSuccess: () => invalidate([{ queryKey: qk.groups, exact: true }]),
  });
}

export function useLeaveGroup(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: () => api.leaveGroup(groupId),
    onSuccess: () => invalidate([{ queryKey: qk.groups, exact: true }]),
  });
}

export function useArchiveGroup(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: () => api.archiveGroup(groupId),
    onSuccess: () => invalidate(groupCacheKeys(groupId)),
  });
}

export function useUpdateMemberRole(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: Role }) =>
      api.updateMemberRole(groupId, memberId, role),
    onSuccess: () => invalidate(groupCacheKeys(groupId)),
  });
}

export function useRemoveMember(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (memberId: string) => api.removeMember(groupId, memberId),
    onSuccess: () => invalidate(groupCacheKeys(groupId)),
  });
}


/**
 * Create a shareable group invite (#812).
 *
 * The admin sees the invitation appear in the group's "pending invites"
 * straight away: `onMutate` appends a placeholder to the cached group detail,
 * `onError` restores the snapshot (both invite modals also surface the
 * failure toast), and `onSuccess` swaps the placeholder for the server's
 * invite so the code and expiry come from the canonical response.
 */
export function useCreateInvite(groupId: string) {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (data: InviteRequest) => api.createInvite(groupId, data),

    onMutate: async (data: InviteRequest) => {
      const groupKey = qk.group(groupId);
      // A refetch landing mid-request would otherwise drop the placeholder.
      await qc.cancelQueries({ queryKey: groupKey });

      const previousGroup = qc.getQueryData<GroupDetail>(groupKey);
      const pending = buildPendingInvite({ groupId, request: data });

      qc.setQueryData<GroupDetail>(groupKey, (old) =>
        appendPendingInvite(old, pending)
      );

      return { previousGroup, pendingId: pending.id };
    },

    onError: (_err, _data, context) => {
      if (context?.previousGroup) {
        qc.setQueryData(qk.group(groupId), context.previousGroup);
      }
    },

    onSuccess: ({ invite }, _data, context) => {
      if (!context?.pendingId) return;
      qc.setQueryData<GroupDetail>(qk.group(groupId), (old) =>
        replacePendingInvite(old, context.pendingId, invite)
      );
    },
  });
}

/**
 * Calculate optimistic group member balances based on an expense split.
 */
export function calculateOptimisticBalances(
  oldBalances: BalancesResponse,
  data: CreateExpenseRequest,
  payerUserId: string
): BalancesResponse {
  const totalAmount = parseFloat(data.amount) || 0;
  const sharesMap = new Map<string, number>();
  const shares = data.shares || [];

  if (data.splitType === "equal" && shares.length > 0) {
    const equalShare = totalAmount / shares.length;
    for (const s of shares) {
      sharesMap.set(s.userId, equalShare);
    }
  } else if (data.splitType === "custom") {
    for (const s of shares) {
      sharesMap.set(s.userId, parseFloat(s.amount || "0") || 0);
    }
  } else if (data.splitType === "percentage") {
    for (const s of shares) {
      sharesMap.set(s.userId, (totalAmount * (s.percent || 0)) / 100);
    }
  }

  const updatedBalances = oldBalances.balances.map((b) => {
    const participantShare = sharesMap.get(b.userId) ?? 0;
    const paidAmount = b.userId === payerUserId ? totalAmount : 0;
    const netDelta = paidAmount - participantShare;
    const currentNet = parseFloat(b.net) || 0;
    const newNet = currentNet + netDelta;

    return {
      ...b,
      net: String(Math.round(newNet * 10000000) / 10000000),
    };
  });

  return {
    ...oldBalances,
    balances: updatedBalances,
  };
}

/**
 * Automatic retries for a failed expense creation, on top of the query
 * client's defaults. A flaky mobile connection is transient by nature and
 * the request carries an `Idempotency-Key` (see the expense form), so a
 * retry cannot create the expense twice.
 */
export const EXPENSE_CREATE_MAX_RETRIES = 2;

/** Exponential backoff (ms) between expense-creation retries, capped. */
export function expenseCreateRetryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 8_000);
}

/**
 * Retry policy for expense creation: retry transient failures (network drops,
 * 5xx) up to the cap, but never a deterministic 4xx response. Retries are
 * only safe because the request carries an idempotency key.
 */
export function shouldRetryExpenseCreate(
  failureCount: number,
  error: unknown
): boolean {
  // Only a *classified* HTTP outcome is worth a second attempt: a dropped
  // connection (status 0) or a transient server-side failure (5xx). A 4xx is
  // deterministic, and an unclassified error is not something a retry can
  // plausibly fix — surface both immediately so the form stays responsive.
  if (!(error instanceof ApiRequestError)) return false;
  const transient = error.status === 0 || error.status >= 500;
  if (!transient) return false;
  return failureCount < EXPENSE_CREATE_MAX_RETRIES;
}

export function useCreateExpense(groupId: string) {
  const invalidate = useInvalidator();
  const qc = useQueryClient();
  const me = useMe();

  return useMutation({
    mutationFn: (data: CreateExpenseRequest) => api.createExpense(groupId, data),
    // Retry only what can succeed on a second attempt. 4xx responses are
    // deterministic (validation, auth), so surface them immediately; network
    // drops and 5xx are worth a bounded retry.
    retry: shouldRetryExpenseCreate,
    retryDelay: expenseCreateRetryDelay,
    // Optimistically update group member balances and activity feed before the API responds
    onMutate: async (data: CreateExpenseRequest) => {
      const expensesKey = qk.expenses(groupId);
      const balanceKey = qk.balances(groupId);
      const activityKey = qk.activity(groupId);

      // Cancel any outgoing refetches so they don't overwrite our optimistic update
      await Promise.all([
        qc.cancelQueries({ queryKey: expensesKey }),
        qc.cancelQueries({ queryKey: balanceKey }),
        qc.cancelQueries({ queryKey: activityKey }),
      ]);

      // Save a snapshot of current query data for rollback on error
      const previousExpenses = qc.getQueriesData({ queryKey: expensesKey });
      const previousBalances = qc.getQueryData<BalancesResponse>(balanceKey);
      const previousActivity = qc.getQueryData<GroupActivityResponse>(activityKey);

      const payer = me.data?.user ?? useAuth.getState().user;

      // Insert the new expense at the top of the list straight away (#375).
      // It carries `isOptimistic`, which the expense card renders dimmed with
      // a "Saving…" badge until the invalidation refetch replaces it with the
      // server's copy (or the rollback below removes it).
      if (payer) {
        const detail = qc.getQueryData<GroupDetail>(qk.group(groupId));
        const memberById = new Map(
          (detail?.members ?? []).map((m) => [m.userId, m.user])
        );
        const optimisticExpense = buildOptimisticExpense({
          groupId,
          request: data,
          payer,
          resolveUser: (userId) =>
            memberById.get(userId) ??
            (payer.id === userId ? payer : undefined),
        });
        qc.setQueriesData({ queryKey: expensesKey }, (old: unknown) =>
          insertOptimisticExpense(old, optimisticExpense)
        );
      }

      // Apply optimistic update only if previous balance cache exists
      if (previousBalances) {
        const payerUserId =
          data.payerUserId ||
          me.data?.user.id ||
          useAuth.getState().user?.id ||
          "";

        qc.setQueryData<BalancesResponse>(balanceKey, (old) => {
          if (!old) return old;
          return calculateOptimisticBalances(old, data, payerUserId);
        });
      }

      // Optimistically insert new activity event into activity feed
      const user = me.data?.user ?? useAuth.getState().user;
      const optEvent = createOptimisticExpenseEvent(
        groupId,
        data,
        user ? { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl } : undefined
      );

      qc.setQueryData<GroupActivityResponse>(activityKey, (old: GroupActivityResponse | undefined) => {
        return calculateOptimisticActivityList(old, optEvent);
      });

      return { previousExpenses, previousBalances, previousActivity };
    },
    // On failure, revert back to saved snapshot and display error toast
    onError: (err, _variables, context) => {
      if (context?.previousExpenses) {
        for (const [queryKey, queryData] of context.previousExpenses) {
          qc.setQueryData(queryKey, queryData);
        }
      }
      if (context?.previousBalances) {
        qc.setQueryData(qk.balances(groupId), context.previousBalances);
      }
      if (context?.previousActivity) {
        qc.setQueryData(qk.activity(groupId), context.previousActivity);
      }
      track("expense_create_failed", { errorCode: telemetryErrorCode(err) });
      handleApiError(err, "Failed to create expense. Balances and activity reverted.");
    },
    // Confirm the expense landed on the server and notify the user.
    onSuccess: (_data, vars) => {
      track("expense_created", { splitType: vars.splitType, participantCount: vars.shares.length });
      toast.success("Expense added successfully");
      // Keep the transaction history in sync alongside the group list so
      // the history page reflects the new expense without a manual refresh.
      qc.invalidateQueries({ queryKey: qk.history });
    },
    // Refetch canonical data on settlement (success or error) so the list,
    // balances, ledger, and activity feed reflect the server's view.
    onSettled: () => {
      invalidate(expenseCacheKeys(groupId));
      qc.invalidateQueries({ queryKey: qk.activity(groupId) });
    },
  });
}

export function useGroupActivity(groupId: string) {
  return useQuery({
    queryKey: qk.activity(groupId),
    queryFn: () => api.getGroupActivity(groupId),
    staleTime: 10_000,
  });
}

export function useDeleteExpense(groupId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidator();

  return useMutation({
    mutationFn: (expenseId: string) => api.deleteExpense(expenseId),

    onMutate: async (expenseId: string) => {
      const expensesKey = qk.expenses(groupId);
      const activityKey = qk.activity(groupId);
      const balancesKey = qk.balances(groupId);

      // Cancel in-flight refetches so they don't overwrite the removal.
      await Promise.all([
        qc.cancelQueries({ queryKey: expensesKey }),
        qc.cancelQueries({ queryKey: activityKey }),
        qc.cancelQueries({ queryKey: balancesKey }),
      ]);

      await qc.cancelQueries({ queryKey: qk.history });

      // Snapshot everything we touch so onError can roll back cleanly.
      const previousExpenses = qc.getQueriesData({ queryKey: expensesKey });
      const previousHistory = qc.getQueriesData({ queryKey: qk.history });
      const previousActivity = qc.getQueryData<GroupActivityResponse>(activityKey);
      const previousBalances = qc.getQueryData<BalancesResponse>(balancesKey);

      // Balance summaries derive from the expense list, so reverse this
      // expense's contribution immediately too (#818).
      const removed = findExpenseInCaches(previousExpenses, expenseId);
      if (previousBalances && removed) {
        qc.setQueryData<BalancesResponse>(balancesKey, (old) =>
          old ? reverseOptimisticExpenseBalances(old, removed) : old
        );
      }

      // Remove the expense from every cache entry that holds it (flat +
      // infinite variants handled by removeOptimisticExpense), including the
      // cross-group history feed (#892).
      qc.setQueriesData({ queryKey: expensesKey }, (old: unknown) =>
        removeOptimisticExpense(old, expenseId)
      );
      qc.setQueriesData({ queryKey: qk.history }, (old: unknown) =>
        removeOptimisticExpense(old, expenseId)
      );

      return { previousExpenses, previousHistory, previousActivity, previousBalances };
    },

    onError: (_err, _expenseId, context) => {
      // Put every cache entry back the way it was.
      for (const snapshot of [context?.previousExpenses, context?.previousHistory]) {
        for (const [queryKey, queryData] of snapshot ?? []) {
          qc.setQueryData(queryKey, queryData);
        }
      }
      if (context?.previousActivity) {
        qc.setQueryData(qk.activity(groupId), context.previousActivity);
      }
      if (context?.previousBalances) {
        qc.setQueryData(qk.balances(groupId), context.previousBalances);
      }
      // The row has already reappeared via the rollback above; the toast is
      // the only signal left that the delete did not happen (#906).
      toast.error("Could not delete the expense. It has been restored.");
    },

    onSettled: () => {
      // Whether it succeeded or failed, let the server's view win.
      invalidate(expenseCacheKeys(groupId));
      qc.invalidateQueries({ queryKey: qk.activity(groupId) });
      qc.invalidateQueries({ queryKey: qk.history });
    },
  });
}

export function useSettleExpense(groupId?: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidator();

  return useMutation({
    mutationFn: ({
      expenseId,
      data,
    }: {
      expenseId: string;
      data?: SettleExpenseRequest;
    }) => api.settleExpense(expenseId, data),

    // Mark the current user's share as `settling` as soon as the intent is
    // requested, so the card reflects the in-flight payment without waiting
    // for a refetch. Only this share is touched — co-participants keep their
    // own status (#906).
    onMutate: async ({ expenseId }) => {
      const userId = useAuth.getState().user?.id;
      if (!groupId || !userId) {
        return { previousExpenses: [], previousHistory: [] };
      }

      const expensesKey = qk.expenses(groupId);
      await Promise.all([
        qc.cancelQueries({ queryKey: expensesKey }),
        qc.cancelQueries({ queryKey: qk.history }),
      ]);

      const previousExpenses = qc.getQueriesData({ queryKey: expensesKey });
      const previousHistory = qc.getQueriesData({ queryKey: qk.history });

      qc.setQueriesData({ queryKey: expensesKey }, (old: unknown) =>
        patchOptimisticShareStatus(old, expenseId, userId, "settling")
      );
      qc.setQueriesData({ queryKey: qk.history }, (old: unknown) =>
        patchOptimisticShareStatus(old, expenseId, userId, "settling")
      );

      return { previousExpenses, previousHistory };
    },

    onError: (_err, _vars, context) => {
      // Restore the exact pre-mutation snapshots on both the group list and
      // the cross-group history feed.
      for (const snapshot of [
        context?.previousExpenses,
        context?.previousHistory,
      ]) {
        for (const [queryKey, queryData] of snapshot ?? []) {
          qc.setQueryData(queryKey, queryData);
        }
      }
    },

    onSettled: () => {
      if (!groupId) return;
      // A success changes the ledger/balance view; a failure re-syncs the
      // rolled-back list with the server.
      invalidate([...expenseCacheKeys(groupId), qk.history]);
      qc.invalidateQueries({ queryKey: qk.activity(groupId) });
    },
  });
}

export function useBulkSettle(groupId: string) {
  // Cache invalidation for bulk settlements happens inside the dialog via
  // useConfirmSettlement — don't duplicate invalidations here or you'll risk
  // double-refetching on success.
  return useMutation({
    mutationFn: (data: BulkSettleRequest) =>
      api.bulkSettleExpenses(groupId, data),
    onSuccess: (_data, vars) => track("bulk_settlement_submitted", { expenseCount: vars.expenseIds.length }),
    onError: (err) => track("bulk_settlement_failed", { errorCode: telemetryErrorCode(err) }),
  });
}

export function useCreateSettlement(groupId: string) {
  return useMutation({
    mutationFn: (data: CreateSettlementRequest) =>
      api.createSettlement(groupId, data),
  });
}

export function useConfirmSettlement(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      settlementId,
      data,
    }: {
      settlementId: string;
      data: ConfirmSettlementRequest;
      optimisticTransfer?: {
        fromUserId: string;
        toUserId: string;
        amount: string;
        assetCode: string;
      };
    }) => api.confirmSettlement(settlementId, data),
    onMutate: async ({ optimisticTransfer }) => {
      const balancesKey = qk.balances(groupId);
      await qc.cancelQueries({ queryKey: balancesKey });
      const previousBalances = qc.getQueryData<BalancesResponse>(balancesKey);

      if (previousBalances && optimisticTransfer) {
        qc.setQueryData<BalancesResponse>(balancesKey, (old) =>
          old ? applyOptimisticSettlement(old, optimisticTransfer) : old
        );
      }

      return { previousBalances };
    },
    onError: (_error, _variables, context) => {
      // The signed transaction and hash in `data` are never recorded.
      track("settlement_failed", { errorCode: telemetryErrorCode(_error) });
      if (context?.previousBalances) {
        qc.setQueryData(qk.balances(groupId), context.previousBalances);
      }
      // A signed payment whose submit request was lost (timeout, 5xx, dropped
      // connection) may still land on Stellar. The settle dialog then checks
      // Horizon directly and owns the messaging (#814); "failed" here would
      // contradict it.
      if (isAmbiguousSubmissionError(_error)) return;
      toast.error("Settlement submission failed. Balances were restored.");
    },
    onSuccess: (_data, vars) => {
      track("settlement_submitted", { status: _data.settlement.status });
      // Seed the polled cache so the dialog reflects "submitted" without
      // forcing an immediate refetch before its first interval tick. Keep the
      // optimistic balance until the status poll reaches a terminal state.
      qc.setQueryData(qk.settlement(vars.settlementId), _data.settlement);
      if (_data.settlement.status !== "confirmed" && _data.settlement.status !== "failed") {
        toast.info("Settlement submitted; waiting for Stellar confirmation");
      }
    },
  });
}

export function useEnableTreasury(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (data: EnableTreasuryRequest) =>
      api.enableTreasury(groupId, data),
    onSuccess: () => invalidate(groupCacheKeys(groupId)),
  });
}

export function useTreasuryDeposit(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (data: TreasuryDepositRequest) =>
      api.treasuryDeposit(groupId, data),
    // Mirrors withdrawal: without this the panel keeps showing the
    // pre-deposit balance until the stale window happens to expire.
    onSuccess: () => invalidate(treasuryCacheKeys(groupId)),
  });
}

export function useTreasuryWithdraw(groupId: string) {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (data: TreasuryWithdrawRequest) =>
      api.treasuryWithdraw(groupId, data),
    onSuccess: () => invalidate(treasuryCacheKeys(groupId)),
  });
}

/**
 * Drop every cached response when the signed-in wallet changes.
 *
 * `invalidateQueries` would keep the previous wallet's groups on screen while
 * the refetch runs; removing them means a new session can never render the old
 * one's data, even for a frame.
 */
export function useWalletScopedCache() {
  const qc = useQueryClient();
  const publicKey = useAuth((s) => s.user?.stellarPublicKey ?? null);
  const previous = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (shouldResetQueryCache(previous.current, publicKey)) {
      qc.removeQueries();
    }
    previous.current = publicKey;
  }, [publicKey, qc]);
}

export function useUpdateMe() {
  const invalidate = useInvalidator();
  return useMutation({
    mutationFn: (data: UpdateMeRequest) => api.updateMe(data),
    onSuccess: () => invalidate([qk.me]),
  });
}
