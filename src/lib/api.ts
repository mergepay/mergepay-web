import type { z } from "zod";
import { API_URL } from "./constants";
import { getToken, useAuth } from "./auth-store";
import { clearClientSession } from "./sessionMonitor";
import { useWalletStore } from "./wallet-store";
import {
  ApiRequestError,
  ApiValidationError,
  networkFailure,
  type HandleApiErrorOptions,
} from "./errorHandler";
import {
  AnchorsResponseSchema,
  AnchorSessionResponseSchema,
  AnchorSessionsResponseSchema,
  AnchorStartResponseSchema,
  BalancesResponseSchema,
  ChallengeResponseSchema,
  ExpenseResponseSchema,
  ExpensesResponseSchema,
  GroupDetailSchema,
  GroupResponseSchema,
  GroupsResponseSchema,
  HistoryResponseSchema,
  InviteResponseSchema,
  LedgerResponseSchema,
  MeResponseSchema,
  OkResponseSchema,
  SettlementIntentResponseSchema,
  SettlementResponseSchema,
  TreasuryHistoryResponseSchema,
  TreasuryInfoResponseSchema,
  TreasuryIntentResponseSchema,
  TreasuryTransactionResponseSchema,
  UploadResponseSchema,
  VerifyResponseSchema,
} from "./schemas";
import type {
  AnchorCompleteRequest,
  AnchorDepositRequest,
  AnchorSessionResponse,
  AnchorSessionsResponse,
  AnchorsResponse,
  AnchorStartResponse,
  AnchorWithdrawRequest,
  BalancesResponse,
  BulkSettleRequest,
  BulkSettlementIntentResponse,
  ChallengeResponse,
  ConfirmSettlementRequest,
  CreateExpenseRequest,
  CreateGroupRequest,
  CreateSettlementRequest,
  EnableTreasuryRequest,
  ExpenseResponse,
  ExpensesResponse,
  GroupActivityResponse,
  GroupDetail,
  GroupResponse,
  GroupsResponse,
  HistoryResponse,
  InviteRequest,
  InviteResponse,
  JoinGroupResponse,
  LedgerResponse,
  MeResponse,
  SettlementIntentResponse,
  SettlementResponse,
  SettleExpenseRequest,
  TreasuryDepositRequest,
  TreasuryHistoryResponse,
  TreasuryInfoResponse,
  TreasuryIntentResponse,
  TreasuryTransactionResponse,
  TreasuryWithdrawRequest,
  UpdateExpenseRequest,
  UpdateMeRequest,
  UploadResponse,
  User,
  VerifyResponse,
  Role,
} from "./types";
import type { ExpensesPage } from "./expenses";
import {
  fetchWithRetry,
  markRetriesExhausted,
  warnPersistentFailure,
  type FetchGiveUp,
} from "./fetchWithRetry";

// Re-export so existing consumers can keep importing the error types from
// "@/lib/api" — the canonical definitions now live in ./errorHandler.
export { ApiRequestError, ApiValidationError };

/** Maximum time (ms) to wait for a create-expense request before timing out. */
export const EXPENSE_CREATE_TIMEOUT_MS = 10_000;

/**
 * Thrown when a fetch request times out (via AbortController).
 * Callers catch this separately from ApiRequestError to offer a
 * safe retry path using the same idempotency key.
 */
export class ApiTimeoutError extends Error {
  constructor(message = "Request timed out") {
    super(message);
    this.name = "ApiTimeoutError";
  }
}

let expiryHandled = false;
let onSessionExpired: (() => void) | null = null;
let refreshInFlight: Promise<string | null> | null = null;

/**
 * Paths whose 401 means "this call was rejected", not "the session died".
 * Refreshing (or tearing the session down) from these would loop: the
 * refresh call would 401, refresh again, and so on.
 */
const SESSION_REFRESH_EXEMPT = new Set([
  "/auth/challenge",
  "/auth/verify",
  "/auth/refresh",
  "/auth/logout",
]);

/** Register the browser-session recovery hook without coupling this module to React. */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

export function isSessionExpired(): boolean {
  return expiryHandled;
}

export function resetSessionExpired(): void {
  expiryHandled = false;
  refreshInFlight = null;
}

function pathnameOf(path: string): string {
  return path.split("?")[0];
}

function isRefreshExempt(path: string): boolean {
  return SESSION_REFRESH_EXEMPT.has(pathnameOf(path));
}

/**
 * Exchange the current bearer token for a new one. One in-flight refresh is
 * shared by every 401 that arrives together, and the refresh request itself
 * bypasses `request()` so a 401 from `/auth/refresh` cannot recurse.
 */
async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  const pending = (async () => {
    try {
      const current = getToken();
      if (!current) return null;
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { Authorization: `Bearer ${current}` },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: unknown; user?: User };
      const user = data.user ?? useAuth.getState().user;
      if (typeof data.token !== "string" || data.token.length === 0 || !user) {
        return null;
      }

      if (getToken() !== current) return null;
      useAuth.getState().setSession(data.token, user);
      expiryHandled = false;
      return data.token;
    } catch {
      return null;
    }

  })();

  refreshInFlight = pending;
  try {
    return await pending;
  } finally {
    if (refreshInFlight === pending) refreshInFlight = null;
  }
  
}

/**
 * Reset the wallet and account-specific stores before showing the re-auth
 * dialog. A refresh failure must leave the same clean state as a logout.
 */
export function markSessionExpired(): void {
  if (expiryHandled) return;
  expiryHandled = true;
  clearClientSession();
  useAuth.getState().setSessionExpired(true);
  useWalletStore.getState().setConnected(false);
  onSessionExpired?.();
}

/**
 * Decide what a 401 on an authenticated call should do.
 *
 * Returns a fresh token when the caller should retry once. Returns null
 * when the session was cleared, or when this 401 belongs to a token that
 * is no longer current (a newer login must not be wiped by an old request).
 */
async function recoverUnauthorized(
  path: string,
  sentToken: string | null
): Promise<string | null> {
  if (!sentToken || expiryHandled) return null;
  if (getToken() !== sentToken) return null;
  if (!isRefreshExempt(path)) {
    const next = await refreshAccessToken();
    if (next) return next;
  }
  if (getToken() === sentToken) markSessionExpired();
  return null;
}

/**
 * Run `send` and, on a 401 for the token we actually sent, try one refresh
 * and one retry. A second 401 ends the session. Further 401s are ignored so
 * a burst of failing queries cannot toast, clear, or redirect in a loop.
 */
async function fetchWithSession(
  path: string,
  sentToken: string | null,
  send: (activeToken: string | null) => Promise<Response>
): Promise<Response> {
  let activeToken = sentToken;
  let res = await send(activeToken);

  if (
    res.status === 401 &&
    activeToken &&
    getToken() === activeToken &&
    !expiryHandled
  ) {
    const next = await recoverUnauthorized(path, activeToken);
    if (next) {
      activeToken = next;
      res = await send(activeToken);
    }
  }

  if (
    res.status === 401 &&
    activeToken &&
    getToken() === activeToken &&
    !expiryHandled
  ) {
    markSessionExpired();
  }

  return res;
}

/**
 * Parse an upstream error response into a `(code, message)` pair.
 *
 * Supports both the new canonical flat shape `{ error: string, code?:
 * string, details?: unknown }` and the legacy nested shape `{ error:
 * { code, message } }` so we stay compatible during the upstream
 * migration.
 *
 * Returns reasonable defaults when the body is missing, malformed,
 * or non-JSON — never throws.
 */
async function parseErrorBody(
  res: Response
): Promise<{ code: string; message: string }> {
  let code = "unknown";
  let message = `Request failed (${res.status})`;
  try {
    const data = (await res.json()) as
      | {
          error?: string | { code?: unknown; message?: unknown };
          code?: unknown;
        }
      | undefined;
    if (data) {
      if (typeof data.error === "string") {
        message = data.error;
        if (typeof data.code === "string") code = data.code;
      } else if (data.error && typeof data.error === "object") {
        const inner = data.error;
        if (typeof inner.code === "string") code = inner.code;
        if (typeof inner.message === "string") message = inner.message;
      }
    }
  } catch {
    // non-JSON error body — keep defaults
  }
  return { code, message };
}

/**
 * The `ApiRequestError` for a failed response, parsed exactly as `request()`
 * parses it: the server's code and message when the body carries them, a
 * status-only message otherwise. For the few hooks that call `fetch` directly,
 * so their failures carry the same status and reason as every other call.
 */
export async function apiErrorFromResponse(res: Response): Promise<ApiRequestError> {
  const { code, message } = await parseErrorBody(res);
  return new ApiRequestError(res.status, code, message);
}

async function request<T>(
  path: string,
  options: RequestInit & { json?: unknown; schema?: z.ZodType<T> } & HandleApiErrorOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let body = options.body;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  let res: Response;
  // Set when fetchWithRetry spent every retry on a transient failure (#791).
  const retry: { gaveUp: FetchGiveUp | null } = { gaveUp: null };
  try {
    // Browser calls go through the same-origin Next.js API proxy
    // (src/app/api/*), which forwards to the backend via API_URL.
    // A 401 on an authenticated call tries one token refresh, then ends
    // the session if the retry is still unauthorized. A GET that fails
    // transiently (dropped connection, 5xx, 408, 429) is retried with
    // backoff first; writes are never repeated.
    res = await fetchWithSession(path, token, (activeToken) => {
      const nextHeaders = { ...headers };
      if (activeToken) nextHeaders.Authorization = `Bearer ${activeToken}`;
      else delete nextHeaders.Authorization;
      return fetchWithRetry(`/api${path}`, { ...options, headers: nextHeaders, body }, {
        onGiveUp: (failure) => {
          retry.gaveUp = failure;
        },
      });
    });
  } catch (err) {
    // fetch only rejects on network-level failures (offline, DNS, CORS)
    // or intentional aborts. Normalize and report centrally — every call
    // site gets the same "Network error" toast instead of a raw TypeError.
    const failure = networkFailure(err, { silent: options.silent });
    throw retry.gaveUp ? markRetriesExhausted(failure) : failure;
  }

  if (!res.ok) {
    const { code, message } = await parseErrorBody(res);
    const error = new ApiRequestError(res.status, code, message);
    if (retry.gaveUp) {
      // The server kept failing through every retry: say so once, and stop
      // React Query from retrying the same request again.
      markRetriesExhausted(error);
      if (!options.silent) warnPersistentFailure("mergepay", retry.gaveUp);
    }
    throw error;
  }

  if (res.status === 204) return undefined as T;

  const parsed: unknown = await res.json();

  if (options.schema) {
    const result = options.schema.safeParse(parsed);
    if (!result.success) {
      // Don't log the raw payload — it may carry billing/account data.
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn(`[mergepay] response failed schema validation: ${path}`);
      }
      throw new ApiValidationError();
    }
    return result.data as T;
  }

  return parsed as T;
}

export const api = {
  // -- auth -----------------------------------------------------------------
  authChallenge: (account: string) =>
    request<ChallengeResponse>("/auth/challenge", {
      method: "POST",
      json: { account },
      schema: ChallengeResponseSchema as unknown as z.ZodType<ChallengeResponse>,
    }),
  authVerify: (transaction: string) =>
    request<VerifyResponse>("/auth/verify", {
      method: "POST",
      json: { transaction },
      schema: VerifyResponseSchema as unknown as z.ZodType<VerifyResponse>,
    }),
  authRefresh: () =>
    request<{ token: string; user: User }>("/auth/refresh", {
      method: "POST",
    }),
  authLogout: () =>
    request<{ ok: boolean }>("/auth/logout", {
      method: "POST",
      schema: OkResponseSchema as unknown as z.ZodType<{ ok: boolean }>,
    }),
  me: () =>
    request<MeResponse>("/me", {
      schema: MeResponseSchema as unknown as z.ZodType<MeResponse>,
    }),
  updateMe: (data: UpdateMeRequest) =>
    request<MeResponse>("/me", {
      method: "PATCH",
      json: data,
      schema: MeResponseSchema as unknown as z.ZodType<MeResponse>,
    }),

  // -- groups ---------------------------------------------------------------
  createGroup: (data: CreateGroupRequest) =>
    request<GroupResponse>("/groups", {
      method: "POST",
      json: data,
      schema: GroupResponseSchema as unknown as z.ZodType<GroupResponse>,
    }),
  listGroups: () =>
    request<GroupsResponse>("/groups", {
      schema: GroupsResponseSchema as unknown as z.ZodType<GroupsResponse>,
    }),
  getGroup: (id: string) =>
    request<GroupDetail>(`/groups/${id}`, {
      schema: GroupDetailSchema as unknown as z.ZodType<GroupDetail>,
    }),
  createInvite: (groupId: string, data: InviteRequest = {}) =>
    request<InviteResponse>(`/groups/${groupId}/invite`, {
      method: "POST",
      json: data,
      schema: InviteResponseSchema as unknown as z.ZodType<InviteResponse>,
    }),
  joinGroup: (code: string) =>
    request<JoinGroupResponse>("/groups/join", {
      method: "POST",
      json: { code },
      schema: GroupResponseSchema as unknown as z.ZodType<JoinGroupResponse>,
    }),
  leaveGroup: (groupId: string) =>
    request<{ ok: boolean }>(`/groups/${groupId}/leave`, {
      method: "POST",
      schema: OkResponseSchema as unknown as z.ZodType<{ ok: boolean }>,
    }),
  archiveGroup: (groupId: string) =>
    request<GroupResponse>(`/groups/${groupId}/archive`, {
      method: "POST",
      schema: GroupResponseSchema as unknown as z.ZodType<GroupResponse>,
    }),
  updateMemberRole: (groupId: string, memberId: string, role: Role) =>
    request<{ ok: boolean }>(`/groups/${groupId}/members/${memberId}/role`, {
      method: "PATCH",
      json: { role },
      schema: OkResponseSchema as unknown as z.ZodType<{ ok: boolean }>,
    }),
  removeMember: (groupId: string, memberId: string) =>
    request<{ ok: boolean }>(`/groups/${groupId}/members/${memberId}`, {
      method: "DELETE",
      schema: OkResponseSchema as unknown as z.ZodType<{ ok: boolean }>,
    }),

  getGroupActivity: async (groupId: string): Promise<GroupActivityResponse> => {
    try {
      return await request<GroupActivityResponse>(`/groups/${groupId}/activity`);
    } catch {
      const [detail, expensesRes] = await Promise.all([
        api.getGroup(groupId).catch(() => null),
        api.listExpenses(groupId).catch(() => ({ expenses: [] })),
      ]);
      const { synthesizeActivityEvents } = await import("./activity");
      return { activities: synthesizeActivityEvents(detail, expensesRes.expenses) };
    }
  },

  // -- expenses ---------------------------------------------------------------
  /**
   * Create a new expense with an optional idempotency key.
   *
   * When `idempotencyKey` is provided it is stripped from the JSON body
   * and sent as the `Idempotency-Key` header. The request is guarded by
   * an `AbortController` timeout — if it fires, an `ApiTimeoutError` is
   * thrown so callers can retry safely with the same key.
   */
  createExpense: async (
    groupId: string,
    data: CreateExpenseRequest
  ): Promise<ExpenseResponse> => {
    const { idempotencyKey, ...body } = data;
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    headers["Content-Type"] = "application/json";

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      EXPENSE_CREATE_TIMEOUT_MS
    );

    try {
      const res = await fetchWithSession(
        `/groups/${groupId}/expenses`,
        token,
        (activeToken) => {
          const nextHeaders = { ...headers };
          if (activeToken) nextHeaders.Authorization = `Bearer ${activeToken}`;
          else delete nextHeaders.Authorization;
          return fetch(`/api/groups/${groupId}/expenses`, {
            method: "POST",
            headers: nextHeaders,
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        }
      );
      clearTimeout(timeoutId);

      if (!res.ok) {
        const { code, message } = await parseErrorBody(res);
        throw new ApiRequestError(res.status, code, message);
      }

      return (await res.json()) as ExpenseResponse;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiTimeoutError();
      }
      throw err;
    }
  },
  listExpenses: (groupId: string) =>
    request<ExpensesResponse>(`/groups/${groupId}/expenses`, {
      schema: ExpensesResponseSchema as unknown as z.ZodType<ExpensesResponse>,
    }),
  /**
   * Cursor-paginated variant. Goes through the local web route at
   * /api/expenses so limit & cursor are validated server-side and so
   * any future route-level enforcement (rate limits, caching) reaches
   * the client transparently.
   *
   * Response shape is `{ data: Expense[], nextCursor: string | null }`,
   * matching the canonical pagination format specified in issue #23.
   */
  listExpensesPage: async (
    groupId: string,
    params: { limit?: number; cursor?: string } = {}
  ): Promise<ExpensesPage> => {
    const search = new URLSearchParams();
    search.set("groupId", groupId);
    if (params.limit !== undefined) search.set("limit", String(params.limit));
    if (params.cursor !== undefined) search.set("cursor", params.cursor);

    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    // Browser-only: this method calls `/api/expenses` on the same
    // origin so we can read the response from the BFF route. Throw
    // loudly — never silently produce a relative-path fetch — when
    // it ever runs outside a browser (RSC, SSR pre-render).
    if (typeof window === "undefined") {
      throw new Error(
        "listExpensesPage requires a browser context (SSR/RSC)."
      );
    }
    const origin = window.location.origin;
    let res: Response;
    try {
      res = await fetchWithSession(
        "/expenses",
        token,
        (activeToken) => {
          const nextHeaders = { ...headers };
          if (activeToken) nextHeaders.Authorization = `Bearer ${activeToken}`;
          else delete nextHeaders.Authorization;
          return fetch(`${origin}/api/expenses?${search.toString()}`, {
            headers: nextHeaders,
          });
        }
      );
    } catch (err) {
      // Same centralized network-failure handling as request() above.
      throw networkFailure(err);
    }

    if (!res.ok) {
      const { code, message } = await parseErrorBody(res);
      throw new ApiRequestError(res.status, code, message);
    }

    // 204 No Content: treat as the end of the stream — return an
    // empty page so callers can stop iterating without special-casing.
    if (res.status === 204) {
      return { data: [], nextCursor: null };
    }
    return (await res.json()) as ExpensesPage;
  },
  getExpense: (id: string) =>
    request<ExpenseResponse>(`/expenses/${id}`, {
      schema: ExpenseResponseSchema as unknown as z.ZodType<ExpenseResponse>,
    }),
  updateExpense: (id: string, data: UpdateExpenseRequest) =>
    request<ExpenseResponse>(`/expenses/${id}`, {
      method: "PATCH",
      json: data,
      schema: ExpenseResponseSchema as unknown as z.ZodType<ExpenseResponse>,
    }),
  deleteExpense: (id: string) =>
    request<{ ok: boolean }>(`/expenses/${id}`, {
      method: "DELETE",
      schema: OkResponseSchema as unknown as z.ZodType<{ ok: boolean }>,
    }),

  // -- settlement -------------------------------------------------------------
  settleExpense: (expenseId: string, data: SettleExpenseRequest = {}) =>
    request<SettlementIntentResponse>(`/expenses/${expenseId}/settle`, {
      method: "POST",
      json: data,
      schema: SettlementIntentResponseSchema as unknown as z.ZodType<SettlementIntentResponse>,
    }),
  bulkSettleExpenses: (groupId: string, data: BulkSettleRequest) =>
    request<BulkSettlementIntentResponse>(
      `/groups/${groupId}/settlements/bulk`,
      { method: "POST", json: data }
    ),
  createSettlement: (groupId: string, data: CreateSettlementRequest) =>
    request<SettlementIntentResponse>(`/groups/${groupId}/settlements`, {
      method: "POST",
      json: data,
      schema: SettlementIntentResponseSchema as unknown as z.ZodType<SettlementIntentResponse>,
    }),
  confirmSettlement: (settlementId: string, data: ConfirmSettlementRequest) =>
    request<SettlementResponse>(`/settlements/${settlementId}/confirm`, {
      method: "POST",
      json: data,
      schema: SettlementResponseSchema as unknown as z.ZodType<SettlementResponse>,
    }),
  /**
   * Polls the current status of a settlement. Used while a settlement is
   * `pending` / `submitted` so the UI can advance to confirmed/failed as
   * the Stellar transaction reaches a terminal state.
   */
  getSettlement: (id: string) =>
    request<SettlementResponse>(`/settlements/${id}`, {
      schema: SettlementResponseSchema as unknown as z.ZodType<SettlementResponse>,
    }),
  getBalances: (groupId: string) =>
    request<BalancesResponse>(`/groups/${groupId}/balances`, {
      schema: BalancesResponseSchema as unknown as z.ZodType<BalancesResponse>,
    }),
  getLedger: (groupId: string, params?: { limit?: number; cursor?: string }) => {
    const search = new URLSearchParams();
    if (params?.limit !== undefined) search.set("limit", String(params.limit));
    if (params?.cursor !== undefined) search.set("cursor", params.cursor);
    const qs = search.toString();
    return request<LedgerResponse>(
      `/groups/${groupId}/ledger${qs ? `?${qs}` : ""}`,
      {
        schema: LedgerResponseSchema as unknown as z.ZodType<LedgerResponse>,
      }
    );
  },

  // -- treasury ----------------------------------------------------------------
  enableTreasury: (groupId: string, data: EnableTreasuryRequest) =>
    request<GroupResponse>(`/groups/${groupId}/treasury/enable`, {
      method: "POST",
      json: data,
      schema: GroupResponseSchema as unknown as z.ZodType<GroupResponse>,
    }),
  treasuryInfo: (groupId: string) =>
    request<TreasuryInfoResponse>(`/groups/${groupId}/treasury`, {
      schema: TreasuryInfoResponseSchema as unknown as z.ZodType<TreasuryInfoResponse>,
    }),
  treasuryDeposit: (groupId: string, data: TreasuryDepositRequest) =>
    request<TreasuryIntentResponse>(`/groups/${groupId}/treasury/deposit`, {
      method: "POST",
      json: data,
      schema: TreasuryIntentResponseSchema as unknown as z.ZodType<TreasuryIntentResponse>,
    }),
  treasuryWithdraw: (groupId: string, data: TreasuryWithdrawRequest) =>
    request<TreasuryIntentResponse>(`/groups/${groupId}/treasury/withdraw`, {
      method: "POST",
      json: data,
      schema: TreasuryIntentResponseSchema as unknown as z.ZodType<TreasuryIntentResponse>,
    }),
  confirmTreasuryTx: (txId: string, data: ConfirmSettlementRequest) =>
    request<TreasuryTransactionResponse>(
      `/treasury-transactions/${txId}/confirm`,
      {
        method: "POST",
        json: data,
        schema: TreasuryTransactionResponseSchema as unknown as z.ZodType<TreasuryTransactionResponse>,
      }
    ),
  treasuryHistory: (groupId: string) =>
    request<TreasuryHistoryResponse>(`/groups/${groupId}/treasury/history`, {
      schema: TreasuryHistoryResponseSchema as unknown as z.ZodType<TreasuryHistoryResponse>,
    }),

  // -- anchors -------------------------------------------------------------------
  listAnchors: () =>
    request<AnchorsResponse>("/anchors", {
      schema: AnchorsResponseSchema as unknown as z.ZodType<AnchorsResponse>,
    }),
  anchorDeposit: (data: AnchorDepositRequest) =>
    request<AnchorStartResponse>("/anchors/deposit", {
      method: "POST",
      json: data,
      schema: AnchorStartResponseSchema as unknown as z.ZodType<AnchorStartResponse>,
    }),
  anchorWithdraw: (data: AnchorWithdrawRequest) =>
    request<AnchorStartResponse>("/anchors/withdraw", {
      method: "POST",
      json: data,
      schema: AnchorStartResponseSchema as unknown as z.ZodType<AnchorStartResponse>,
    }),
  anchorComplete: (sessionId: string, data: AnchorCompleteRequest) =>
    request<AnchorSessionResponse>(`/anchors/sessions/${sessionId}/complete`, {
      method: "POST",
      json: data,
      schema: AnchorSessionResponseSchema as unknown as z.ZodType<AnchorSessionResponse>,
    }),
  anchorSession: (sessionId: string) =>
    request<AnchorSessionResponse>(`/anchors/sessions/${sessionId}`, {
      schema: AnchorSessionResponseSchema as unknown as z.ZodType<AnchorSessionResponse>,
    }),
  anchorSessions: () =>
    request<AnchorSessionsResponse>("/anchors/sessions", {
      schema: AnchorSessionsResponseSchema as unknown as z.ZodType<AnchorSessionsResponse>,
    }),
  getAnchorSession: (sessionId: string) =>
    request<AnchorSessionResponse>(`/anchors/sessions/${sessionId}`, {
      schema: AnchorSessionResponseSchema as unknown as z.ZodType<AnchorSessionResponse>,
    }),

  // -- history & uploads ------------------------------------------------------------
  /**
   * Fetch the user's global expense + settlement history.
   *
   * When `params` are passed the response shape MUST include `nextCursor`
   * (type `HistoryResponse`), matching the cursor-paginated page contract.
   * Callers that want the full dataset at once should omit params and rely
   * on the pre-existing legacy response shape.
   */
  history: (params?: { limit?: number; cursor?: string }) => {
    const search = new URLSearchParams();
    if (params?.limit !== undefined) search.set("limit", String(params.limit));
    if (params?.cursor !== undefined) search.set("cursor", params.cursor);
    const qs = search.toString();
    const path = qs ? `/history?${qs}` : "/history";
    return request<HistoryResponse>(path, {
      schema: HistoryResponseSchema as unknown as z.ZodType<HistoryResponse>,
    });
  },
  uploadReceipt: async (file: File): Promise<UploadResponse> => {
    const form = new FormData();
    form.append("file", file);
    return request<UploadResponse>("/uploads/receipt", {
      method: "POST",
      body: form,
      schema: UploadResponseSchema as unknown as z.ZodType<UploadResponse>,
    });
  },
};

/**
 * Fetch invite details by code without redeeming the invite.
 * Kept outside the `api` object to avoid TypeScript inference-depth
 * issues with the very large object literal.
 */
export function getInviteByCode(code: string) {
  return request<InviteResponse>(`/invites/${encodeURIComponent(code)}`, {
    schema: InviteResponseSchema as unknown as z.ZodType<InviteResponse>,
  });
}
