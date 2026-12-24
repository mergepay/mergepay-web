/**
 * Mergepay API contract.
 *
 * This file is the single source of truth for every payload exchanged with
 * mergepay-api. The backend mirrors these shapes with Zod schemas.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/**
 * Stellar network the app is configured against. The API builds every
 * transaction envelope for this network, so a wallet pointed anywhere
 * else cannot produce a signature the API will accept.
 */
export type StellarNetwork = "testnet" | "public";

export type Role = "admin" | "member" | "viewer";
export type SplitType = "equal" | "custom" | "percentage";
export type ShareStatus = "pending" | "settling" | "settled";
export type SettlementStatus = "pending" | "submitted" | "settling" | "confirmed" | "failed";
export type TreasuryDirection = "deposit" | "withdrawal";
export type TreasuryTxStatus =
  | "pending"
  | "awaiting_signatures"
  | "submitted"
  | "confirmed"
  | "failed";
export type AnchorSessionKind = "deposit" | "withdrawal";
export type AnchorSessionStatus =
  | "incomplete"
  | "pending_user_transfer_start"
  | "pending_external"
  | "pending_anchor"
  | "no_market_active"
  | "completed"
  | "error"
  | "refunded";

/**
 * Canonical shape of every API error response. Mirrors the body
 * emitted by `apiError` in `src/lib/apiHelpers.ts`.
 */
export interface ApiError {
  /** Human-readable error message. */
  error: string;
  /** Optional machine-readable error code (e.g. "INVALID_INPUT"). */
  code?: string;
  /** Optional additional context (e.g. Zod validation issues). */
  details?: unknown;
}

// ---------------------------------------------------------------------------
// Users & auth
// ---------------------------------------------------------------------------

export interface User {
  id: string;
  stellarPublicKey: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface ChallengeRequest {
  account: string;
}

export interface ChallengeResponse {
  /** SEP-10 challenge transaction envelope, base64 XDR */
  transaction: string;
  networkPassphrase: string;
}

export interface VerifyRequest {
  /** Signed SEP-10 challenge transaction, base64 XDR */
  transaction: string;
}

export interface VerifyResponse {
  token: string;
  user: User;
}

export interface MeResponse {
  user: User;
}

/** Stable, typed failure modes for a Freighter wallet connection attempt. */
export type WalletConnectionErrorCode =
  | "not_installed"
  | "locked"
  | "user_rejected"
  | "timeout"
  | "disconnected"
  | "network"
  | "network_mismatch"
  | "unknown";

/** Recovery step the UI should offer for a wallet failure. */
export type WalletConnectionAction =
  | "install"
  | "unlock"
  | "retry"
  | "switch_network";

/**
 * User-facing wallet connection failure. `code` is the stable contract;
 * `message` and optional guidance are safe to render without raw provider
 * details.
 */
export interface WalletConnectionError {
  code: WalletConnectionErrorCode;
  message: string;
  guidance?: string;
  action?: WalletConnectionAction;
  actionLabel?: string;
  recoverable?: boolean;
  installUrl?: string;
  walletNetwork?: string;
  expectedNetwork?: string;
}

export interface UpdateMeRequest {
  displayName?: string;
  avatarUrl?: string | null;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export interface Group {
  id: string;
  name: string;
  description: string | null;
  createdByUserId: string;
  treasuryEnabled: boolean;
  treasuryAccountPublicKey: string | null;
  treasuryRequiredSigners: number | null;
  archived: boolean;
  createdAt: string;
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  /**
   * Optional on the wire: payloads from before roles existed omit it. The
   * response schema defaults a missing role to "member", and readers go
   * through `memberRole()` (src/lib/group-utils.ts), so an old payload never
   * grants admin by accident (#778).
   */
  role?: Role;
  joinedAt: string;
  user: User;
}

export interface PortfolioSummary {
  totalValueFiat: string;
  fiatCurrency: string;
  assetBreakdown: Array<{
    assetCode: string;
    assetIssuer: string | null;
    amount: string;
    fiatValue: string;
  }>;
}

export interface GroupSummary extends Group {
  memberCount: number;
  /** Net balance for the requesting user across the group, signed decimal string. */
  yourNet: string;
  netAssetCode: string;
}

export interface GroupDetail {
  group: Group;
  members: GroupMember[];
  yourRole: Role;
  /**
   * Invites created from this client that have not been redeemed yet (#812).
   *
   * The API only returns the member roster, so these live exclusively in the
   * React Query cache: a freshly generated invite is appended optimistically
   * while the request is in flight and reconciled with the server's copy once
   * it succeeds. Optional so payloads read from the API stay valid.
   */
  pendingInvites?: PendingGroupInvite[];
}

/**
 * A group invite that has been sent but not yet accepted.
 *
 * `code` is `null` until the API answers, which is why members-panel renders
 * the pending state rather than a copy affordance for those rows.
 */
export interface PendingGroupInvite {
  id: string;
  groupId: string;
  code: string | null;
  maxUses: number | null;
  expiresAt: string | null;
  createdAt: string;
  pending: boolean;
}

export interface CreateGroupRequest {
  name: string;
  description?: string;
}

export interface GroupsResponse {
  groups: GroupSummary[];
}

export interface GroupResponse {
  group: Group;
}

export interface InviteRequest {
  maxUses?: number;
  expiresInHours?: number;
}

export interface Invite {
  id: string;
  groupId: string;
  code: string;
  url: string;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  createdAt: string;
}

export interface InviteResponse {
  invite: Invite;
}

export interface JoinGroupRequest {
  code: string;
}

export interface JoinGroupResponse {
  group: Group;
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export interface ExpenseShareInput {
  userId: string;
  /** Required for splitType=custom — decimal string */
  amount?: string;
  /** Required for splitType=percentage — 0..100 */
  percent?: number;
}

export interface CreateExpenseRequest {
  title: string;
  description?: string;
  /** Decimal string, e.g. "42.5000000" */
  amount: string;
  assetCode: string;
  assetIssuer?: string | null;
  splitType: SplitType;
  /** Participating members. For equal split only userId is needed. */
  shares: ExpenseShareInput[];
  payerUserId?: string;
  memo?: string;
  receiptUrl?: string | null;
  /**
   * Opaque client-generated UUID sent as the `Idempotency-Key` header.
   * The server uses it to deduplicate duplicate submissions — if a
   * request times out and the user retries with the same key, a second
   * expense is NOT created. Omitted from the JSON body.
   */
  idempotencyKey?: string;
}

export interface UpdateExpenseRequest {
  title?: string;
  description?: string;
  memo?: string;
  receiptUrl?: string | null;
}

export interface ExpenseShare {
  id: string;
  expenseId: string;
  userId: string;
  user: User;
  shareAmount: string;
  status: ShareStatus;
}

export interface Expense {
  id: string;
  groupId: string;
  payerUserId: string;
  payer: User;
  title: string;
  description: string | null;
  amount: string;
  assetCode: string;
  assetIssuer: string | null;
  splitType: SplitType;
  memo: string | null;
  receiptUrl: string | null;
  createdAt: string;
  shares: ExpenseShare[];
  isOptimistic?: boolean;
  pending?: boolean;
}

export interface ExpensesResponse {
  expenses: Expense[];
}

export interface ExpenseResponse {
  expense: Expense;
}

// ---------------------------------------------------------------------------
// Balances, settlements & ledger
// ---------------------------------------------------------------------------

export interface MemberBalance {
  userId: string;
  user: User;
  /** Signed decimal string: positive = is owed, negative = owes. */
  net: string;
  assetCode: string;
  /** Optional for compatibility with older balance responses that sent only the code. */
  assetIssuer?: string | null;
}

export interface SettlementSuggestion {
  fromUserId: string;
  from: User;
  toUserId: string;
  to: User;
  amount: string;
  assetCode: string;
  assetIssuer: string | null;
}

export interface BalancesResponse {
  balances: MemberBalance[];
  suggestions: SettlementSuggestion[];
}

export interface Settlement {
  id: string;
  groupId: string;
  fromUserId: string;
  from: User;
  toUserId: string;
  to: User;
  amount: string;
  assetCode: string;
  assetIssuer: string | null;
  stellarTxHash: string | null;
  status: SettlementStatus;
  memo: string | null;
  expenseId: string | null;
  createdAt: string;
}

/** Settle a single expense share (the caller's own share). */
export interface SettleExpenseRequest {
  /** Optional: settle with a different asset via path payment. */
  assetCode?: string;
  assetIssuer?: string | null;
}

/** Settle-up against net balance inside a group. */
export interface CreateSettlementRequest {
  toUserId: string;
  amount: string;
  assetCode: string;
  assetIssuer?: string | null;
}

export interface SettlementIntentResponse {
  settlement: Settlement;
  /** Unsigned payment transaction, base64 XDR — sign with your wallet. */
  xdr: string;
  networkPassphrase: string;
}

export interface ConfirmSettlementRequest {
  signedXdr: string;
}

export interface SettlementResponse {
  settlement: Settlement;
}

export interface SettlementsResponse {
  settlements: Settlement[];
}

// ---------------------------------------------------------------------------
// Bulk settlement (issue #31)
// ---------------------------------------------------------------------------

export interface BulkSettleRequest {
  expenseIds: string[];
  assetCode?: string;
  assetIssuer?: string | null;
}

export interface BulkSettlementIntentResponse {
  /** The settlement record persisted by the API for this batch. */
  settlement: Settlement;
  /** Expense IDs covered by this batched settlement. */
  expenseIds: string[];
  /** Total amount being settled in the bulk payment. */
  totalAmount: string;
  /** Unsigned batched payment transaction, base64 XDR — sign with your wallet. */
  xdr: string;
  networkPassphrase: string;
}

export type LedgerEntry =
  | { type: "expense"; createdAt: string; expense: Expense }
  | { type: "settlement"; createdAt: string; settlement: Settlement }
  | { type: "treasury"; createdAt: string; treasuryTransaction: TreasuryTransaction };

export interface LedgerResponse {
  entries: LedgerEntry[];
  /** Opaque base64url cursor for the next page, or `null` on the last page. */
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Treasury
// ---------------------------------------------------------------------------

export interface TreasuryTransaction {
  id: string;
  groupId: string;
  userId: string | null;
  user: User | null;
  direction: TreasuryDirection;
  amount: string;
  assetCode: string;
  assetIssuer: string | null;
  destination: string | null;
  stellarTxHash: string | null;
  status: TreasuryTxStatus;
  memo: string | null;
  createdAt: string;
}

export interface EnableTreasuryRequest {
  /** Public key of the shared treasury account (created in the wallet, never by the API). */
  publicKey: string;
  requiredSigners?: number;
}

export interface TreasuryDepositRequest {
  amount: string;
  assetCode: string;
  assetIssuer?: string | null;
}

export interface TreasuryWithdrawRequest {
  amount: string;
  assetCode: string;
  assetIssuer?: string | null;
  destination: string;
}

export interface TreasuryIntentResponse {
  treasuryTransaction: TreasuryTransaction;
  xdr: string;
  networkPassphrase: string;
}

export interface TreasuryTransactionResponse {
  treasuryTransaction: TreasuryTransaction;
}

export interface TreasuryHistoryResponse {
  transactions: TreasuryTransaction[];
}

export interface TreasuryBalance {
  assetCode: string;
  assetIssuer: string | null;
  balance: string;
}

export interface TreasuryInfoResponse {
  publicKey: string;
  balances: TreasuryBalance[];
  signers: { key: string; weight: number }[];
  thresholds: { low: number; med: number; high: number };
}

// ---------------------------------------------------------------------------
// Anchors (SEP-24)
// ---------------------------------------------------------------------------

export interface AnchorInfo {
  name: string;
  homeDomain: string;
  assets: { code: string; issuer: string | null }[];
}

export interface AnchorsResponse {
  anchors: AnchorInfo[];
}

export interface AnchorSession {
  id: string;
  userId: string;
  anchorName: string;
  kind: AnchorSessionKind;
  assetCode: string;
  /** SEP-24 interactive URL to open in a popup/iframe. */
  interactiveUrl: string | null;
  externalTransactionId: string | null;
  status: AnchorSessionStatus;
  createdAt: string;
}

/**
 * Values a SEP-24 start request can prefill on the anchor's interactive
 * page. All optional: an anchor collects anything that is missing itself.
 * Validated client-side by `src/lib/validations/anchor.ts` before submission.
 */
export interface AnchorTransferPrefill {
  /** Transfer amount as a plain decimal string (e.g. "12.5"). */
  amount?: string;
  /** Stellar account the anchor should fund (deposit) or pay out (withdrawal). */
  destination?: string;
  /** Text memo attached to the transfer (max 28 bytes on Stellar). */
  memo?: string;
}

export interface AnchorDepositRequest extends AnchorTransferPrefill {
  assetCode: string;
  anchorName?: string;
}

export interface AnchorWithdrawRequest extends AnchorTransferPrefill {
  assetCode: string;
  anchorName?: string;
}

/**
 * Step 1 of a SEP-24 flow: the API fetches a SEP-10 challenge *from the
 * anchor* for the user's account. The wallet signs it, then the client calls
 * POST /anchors/sessions/:id/complete to exchange it for the interactive URL.
 */
export interface AnchorStartResponse {
  session: AnchorSession;
  challenge: {
    transaction: string;
    networkPassphrase: string;
  };
}

export interface AnchorCompleteRequest {
  signedXdr: string;
}

export interface AnchorSessionResponse {
  session: AnchorSession;
}

export interface AnchorSessionsResponse {
  sessions: AnchorSession[];
}

/**
 * How an anchor's SEP-24 interactive UI is presented.
 *
 * Anchors that forbid framing (`frame-ancestors` / `X-Frame-Options`) must
 * be opened in a popup window instead of an inline iframe.
 */
export type AnchorInteractiveMode = "iframe" | "popup";

/**
 * Resolved SEP-24 interactive details for a started transfer.
 *
 * Built from the session returned by `POST /anchors/sessions/:id/complete`
 * after the wallet signs the anchor's SEP-10 challenge. The modal renders the
 * anchor-hosted transaction URL and any customer/KYC fields the anchor
 * requires before the transfer can settle.
 */
export interface AnchorInteractiveInfo {
  /** The underlying SEP-24 session (source of truth for status). */
  session: AnchorSession;
  /** Anchor-hosted transfer/KYC URL, or `null` when not issued / not https. */
  interactiveUrl: string | null;
  /** Preferred presentation mode for the interactive URL. */
  mode: AnchorInteractiveMode;
  /** Customer/KYC fields the anchor reports as required, if any. */
  customerFields: string[];
}

// ---------------------------------------------------------------------------
// History & uploads
// ---------------------------------------------------------------------------

export interface HistoryResponse {
  expenses: Expense[];
  settlements: Settlement[];
  /** Opaque base64url cursor for the next page, or `null` on the last page. */
  nextCursor: string | null;
}

export interface UploadResponse {
  id: string;
  url: string;
}

// ---------------------------------------------------------------------------
// Trustlines & Multi-Asset Balancer
// ---------------------------------------------------------------------------

export interface ConfiguredAsset {
  code: string;
  issuer: string | null;
  name?: string;
}

/**
 * Asset codes the app can settle in. XLM is the native asset; USDC is the
 * supported issued asset (see `SETTLEMENT_ASSETS` in `src/lib/constants.ts`).
 */
export type SettlementAssetCode = "XLM" | "USDC";

/** Quote side of a ticker pair: a settlement asset or the USD reference. */
export type TickerQuoteCode = SettlementAssetCode | "USD";

/**
 * A trading pair shown by the exchange-rate ticker (#904), e.g. XLM/USD
 * ("how many USD is 1 XLM") or USDC/XLM ("how many XLM is 1 USDC").
 */
export interface AssetTickerPair {
  base: SettlementAssetCode;
  quote: TickerQuoteCode;
}

/** USD reference prices for the settlement assets, as the ticker caches them. */
export interface AssetUsdPrices {
  XLM: number;
  USDC: number;
}

export interface HorizonBalanceItem {
  asset_type: string;
  balance: string;
  asset_code?: string;
  asset_issuer?: string;
  limit?: string;
}

export interface TrustlineAsset {
  code: string;
  issuer: string | null;
  name?: string;
  balance: string;
  hasTrustline: boolean;
  limit?: string;
}

export interface AssetTrustlineWidgetProps {
  /** Optional connected account public key. Falls back to active auth/wallet key. */
  publicKey?: string;
  /** Assets to inspect and verify. Defaults to SETTLEMENT_ASSETS (XLM, USDC). */
  requiredAssets?: ConfiguredAsset[];
  /** Minimum balance thresholds required for each asset. */
  minimumBalances?: Record<string, string | number>;
  /** Callback fired when a trustline is successfully added through the widget. */
  onTrustlineAdded?: (assetCode: string) => void;
  /** Optional container CSS class. */
  className?: string;
  /** Whether to render in compact presentation mode. */
  compact?: boolean;
}

// ---------------------------------------------------------------------------
// Group Activity Feed
// ---------------------------------------------------------------------------

export type GroupActivityType =
  | "expense_created"
  | "payment_settled"
  | "member_joined"
  | "expense_deleted";

export interface GroupActivityActor {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface GroupActivityEvent {
  id: string;
  groupId: string;
  type: GroupActivityType;
  actor: GroupActivityActor;
  description: string;
  amount?: string;
  assetCode?: string;
  timestamp: string;
  isOptimistic?: boolean;
  status?: SettlementStatus;
  /** On-chain memo tag (`MP:…`) of the expense or settlement, when it has one. */
  memo?: string | null;
  metadata?: Record<string, unknown>;
}

export interface GroupActivityResponse {
  activities: GroupActivityEvent[];
}
