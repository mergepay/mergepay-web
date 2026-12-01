import { expect, test, type Page, type Route } from "@playwright/test";
import * as StellarSdk from "@stellar/stellar-sdk";

/**
 * Complete expense splitting and settlement workflow (#839).
 *
 *   sign in with Freighter → create a group → add an expense with a custom
 *   ("Exact amounts") split → read the resulting balances → initiate the
 *   settlement of your debt and see it confirmed on Stellar.
 *
 * Deterministic and fully offline:
 *   - **Freighter** is answered in-page over the `window.postMessage`
 *     protocol `@stellar/freighter-api` speaks, so the real SEP-10 login and
 *     the real `signTransaction` call both run.
 *   - **The MergePay API** is an in-memory fake that keeps the custom shares
 *     it is sent, does the balance arithmetic in stroops, and issues a genuine
 *     Stellar payment envelope for the settlement intent.
 *   - **Horizon** answers account lookups; every other third-party host is
 *     refused.
 *
 * The spec lives under `e2e/`, the Playwright `testDir`, so the CI
 * `npm run test:e2e` step runs it with the rest of the suite.
 */

test.describe.configure({ timeout: 150_000 });

// ---------------------------------------------------------------------------
// Network the app under test targets (see ci.yml)
// ---------------------------------------------------------------------------

const NETWORK_ALIASES: Record<string, "public" | "testnet"> = {
  public: "public",
  pubnet: "public",
  mainnet: "public",
  testnet: "testnet",
  test: "testnet",
};
const NETWORK: "public" | "testnet" =
  NETWORK_ALIASES[(process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "").trim().toLowerCase()] ?? "public";
const NETWORK_PASSPHRASE =
  NETWORK === "testnet" ? "Test SDF Network ; September 2015" : "Public Global Stellar Network ; September 2015";

// ---------------------------------------------------------------------------
// People. The group page treats `user-1` as the signed-in user.
// ---------------------------------------------------------------------------

const ACCOUNTS = [
  { id: "user-1", displayName: "Temi", stellarPublicKey: "GBLI7JERBEGKK3DLZNR7B2TNGDNNUMX5X5R5JCS3TODZNCKJA7W6KG7M" },
  { id: "user-2", displayName: "Ada", stellarPublicKey: "GCEW4M2WOHOJ4IJA76QVSHEPG7W5VEZFE7KQKZ3IV4TQZH2YC4ARO4YC" },
] as const;
const [TEMI, ADA] = ACCOUNTS;

function userDto(userId: string) {
  const account = ACCOUNTS.find((a) => a.id === userId) ?? TEMI;
  return { ...account, avatarUrl: null, createdAt: "2026-01-01T00:00:00.000Z" };
}

// ---------------------------------------------------------------------------
// Exact money: amounts are decimal strings on the wire, stroops in the fake
// ---------------------------------------------------------------------------

const STROOPS = 10_000_000n;

function toStroops(value: string): bigint {
  const negative = value.trim().startsWith("-");
  const [whole, fraction = ""] = value.replace(/^[+-]/, "").split(".");
  const units = BigInt(whole || "0") * STROOPS + BigInt(fraction.padEnd(7, "0").slice(0, 7));
  return negative ? -units : units;
}

function fromStroops(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  const fraction = (abs % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${abs / STROOPS}${fraction ? `.${fraction}` : ""}`;
}

// ---------------------------------------------------------------------------
// A real, unsigned Stellar payment envelope for the settlement intent
// ---------------------------------------------------------------------------

/** The slice of the SDK this spec uses (the app-wide type shim is narrower). */
interface Sdk {
  Account: new (accountId: string, sequence: string) => unknown;
  Asset: { native(): unknown };
  Memo: { text(value: string): unknown };
  Operation: { payment(opts: { destination: string; asset: unknown; amount: string }): unknown };
  TransactionBuilder: new (
    source: unknown,
    opts: { fee: string; networkPassphrase: string }
  ) => {
    addOperation(op: unknown): InstanceType<Sdk["TransactionBuilder"]>;
    addMemo(memo: unknown): InstanceType<Sdk["TransactionBuilder"]>;
    setTimeout(seconds: number): InstanceType<Sdk["TransactionBuilder"]>;
    build(): { toXDR(): string; hash(): { toString(encoding: "hex"): string } };
  };
}
const sdk = StellarSdk as unknown as Sdk;

function paymentEnvelope(from: string, to: string, amount: string, memo: string) {
  const tx = new sdk.TransactionBuilder(new sdk.Account(from, "4242"), {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(sdk.Operation.payment({ destination: to, asset: sdk.Asset.native(), amount }))
    .addMemo(sdk.Memo.text(memo))
    .setTimeout(600)
    .build();
  return { xdr: tx.toXDR(), hash: tx.hash().toString("hex") };
}

// ---------------------------------------------------------------------------
// Freighter, answered in-page
// ---------------------------------------------------------------------------

async function installFreighter(page: Page): Promise<void> {
  const wallet: [string, string, string, string, string] = [
    TEMI.stellarPublicKey,
    NETWORK === "testnet" ? "TESTNET" : "PUBLIC",
    NETWORK === "testnet" ? "Testnet" : "Public",
    NETWORK === "testnet" ? "https://horizon-testnet.stellar.org" : "https://horizon.stellar.org",
    NETWORK_PASSPHRASE,
  ];
  await page.addInitScript(([publicKey, network, networkName, networkUrl, networkPassphrase]) => {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const request = event.data as Record<string, unknown> | null;
      if (request?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      // freighter-api 4.x matches replies on the misspelled `messagedId`.
      const reply = (payload: Record<string, unknown>) =>
        window.postMessage(
          { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: request.messageId, ...payload },
          window.location.origin
        );
      switch (request.type) {
        case "REQUEST_CONNECTION_STATUS":
          return reply({ isConnected: true });
        case "REQUEST_ALLOWED_STATUS":
        case "SET_ALLOWED_STATUS":
          return reply({ isAllowed: true });
        case "REQUEST_ACCESS":
        case "REQUEST_PUBLIC_KEY":
          return reply({ publicKey });
        case "REQUEST_NETWORK":
        case "REQUEST_NETWORK_DETAILS":
          return reply({ networkDetails: { network, networkName, networkUrl, networkPassphrase } });
        case "SUBMIT_TRANSACTION":
          (window as unknown as { __signed?: string[] }).__signed = [
            ...((window as unknown as { __signed?: string[] }).__signed ?? []),
            String(request.transactionXdr),
          ];
          return reply({ signedTransaction: request.transactionXdr, signerAddress: publicKey });
        default:
          return reply({ apiError: { code: -1, message: `Unhandled Freighter request: ${String(request.type)}` } });
      }
    });
    // Submit buttons gate on connectivity; intercepted requests must not read as offline.
    Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true });
  }, wallet);
}

// ---------------------------------------------------------------------------
// The MergePay API, in memory
// ---------------------------------------------------------------------------

interface FakeExpense {
  id: string;
  groupId: string;
  payerUserId: string;
  title: string;
  amount: string;
  splitType: "equal" | "custom";
  createdAt: string;
  shares: { userId: string; shareAmount: string }[];
}

interface FakeSettlement {
  id: string;
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amount: string;
  memo: string;
  status: "pending" | "submitted" | "confirmed";
  stellarTxHash: string | null;
  xdr: string;
  hash: string;
  createdAt: string;
}

interface FakeGroup {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  memberUserIds: string[];
  expenses: FakeExpense[];
  settlements: FakeSettlement[];
}

class FakeMergePay {
  readonly groups: FakeGroup[] = [];
  readonly unmatched: string[] = [];
  readonly groupBodies: Record<string, unknown>[] = [];
  readonly expenseBodies: Record<string, unknown>[] = [];
  readonly settlementBodies: Record<string, unknown>[] = [];
  readonly confirmBodies: Record<string, unknown>[] = [];
  private seq = 0;

  private next(prefix: string) {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  /** Another member records an equally split expense from their own device. */
  recordEqualExpenseBy(groupId: string, payerUserId: string, title: string, amount: string): void {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) throw new Error(`no group ${groupId}`);
    const total = toStroops(amount);
    const size = BigInt(group.memberUserIds.length);
    group.expenses.unshift({
      id: this.next("exp"),
      groupId,
      payerUserId,
      title,
      amount,
      splitType: "equal",
      createdAt: new Date(Date.now() - 30_000).toISOString(),
      shares: group.memberUserIds.map((userId, i) => ({
        userId,
        shareAmount: fromStroops(total / size + (BigInt(i) < total % size ? 1n : 0n)),
      })),
    });
  }

  /** Net position in XLM: paid − owed, adjusted by confirmed settlements. */
  netOf(group: FakeGroup, userId: string): bigint {
    let net = 0n;
    for (const e of group.expenses) {
      if (e.payerUserId === userId) net += toStroops(e.amount);
      for (const s of e.shares) if (s.userId === userId) net -= toStroops(s.shareAmount);
    }
    for (const s of group.settlements) {
      if (s.status !== "confirmed") continue;
      if (s.fromUserId === userId) net += toStroops(s.amount);
      if (s.toUserId === userId) net -= toStroops(s.amount);
    }
    return net;
  }

  private groupDto(g: FakeGroup) {
    return {
      id: g.id,
      name: g.name,
      description: g.description,
      createdByUserId: TEMI.id,
      treasuryEnabled: false,
      treasuryAccountPublicKey: null,
      treasuryRequiredSigners: null,
      archived: false,
      createdAt: g.createdAt,
    };
  }

  private expenseDto(e: FakeExpense) {
    return {
      id: e.id,
      groupId: e.groupId,
      payerUserId: e.payerUserId,
      payer: userDto(e.payerUserId),
      title: e.title,
      description: null,
      amount: e.amount,
      assetCode: "XLM",
      assetIssuer: null,
      splitType: e.splitType,
      memo: null,
      receiptUrl: null,
      createdAt: e.createdAt,
      shares: e.shares.map((s) => ({
        id: `${e.id}-${s.userId}`,
        expenseId: e.id,
        userId: s.userId,
        user: userDto(s.userId),
        shareAmount: s.shareAmount,
        status: "pending",
      })),
    };
  }

  private settlementDto(s: FakeSettlement) {
    return {
      id: s.id,
      groupId: s.groupId,
      fromUserId: s.fromUserId,
      from: userDto(s.fromUserId),
      toUserId: s.toUserId,
      to: userDto(s.toUserId),
      amount: s.amount,
      assetCode: "XLM",
      assetIssuer: null,
      stellarTxHash: s.stellarTxHash,
      status: s.status,
      memo: s.memo,
      expenseId: null,
      createdAt: s.createdAt,
    };
  }

  async dispatch(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(/\/$/, "");
    const send = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const body = (): Record<string, unknown> => {
      try {
        return (request.postDataJSON() ?? {}) as Record<string, unknown>;
      } catch {
        return {};
      }
    };

    if (path === "/api/health") {
      return send({ status: "ok", uptime: 1, timestamp: new Date().toISOString(), dependencies: { api: "ok", stellar: "ok" } });
    }
    if (path === "/api/anchors") return send({ anchors: [] });
    if (path === "/api/anchors/sessions") return send({ sessions: [] });
    if (path === "/api/history") return send({ expenses: [], settlements: [], nextCursor: null });
    if (path === "/api/me") return send({ user: userDto(TEMI.id) });
    if (path === "/api/auth/challenge") {
      return send({ transaction: "e2e-sep10-challenge-xdr", networkPassphrase: NETWORK_PASSPHRASE });
    }
    if (path === "/api/auth/verify" || path === "/api/auth/refresh") {
      return send({ token: sessionToken(), user: userDto(TEMI.id) });
    }
    if (path === "/api/auth/logout") return send({ ok: true });

    if (path === "/api/groups") {
      if (method === "POST") {
        const data = body() as { name?: string; description?: string };
        this.groupBodies.push(data);
        const group: FakeGroup = {
          id: this.next("grp"),
          name: String(data.name ?? "").trim(),
          description: data.description?.trim() || null,
          createdAt: new Date(Date.now() - 60_000).toISOString(),
          // The real API adds the creator and invites the rest; Ada is seeded
          // here so the group can split straight away.
          memberUserIds: ACCOUNTS.map((a) => a.id),
          expenses: [],
          settlements: [],
        };
        this.groups.push(group);
        return send({ group: this.groupDto(group) }, 201);
      }
      return send({
        groups: this.groups.map((g) => ({
          ...this.groupDto(g),
          memberCount: g.memberUserIds.length,
          yourNet: fromStroops(this.netOf(g, TEMI.id)),
          netAssetCode: "XLM",
        })),
      });
    }

    const settlementRoute = /^\/api\/settlements\/([^/]+)(\/confirm)?$/.exec(path);
    if (settlementRoute) {
      const settlement = this.groups.flatMap((g) => g.settlements).find((s) => s.id === settlementRoute[1]);
      if (!settlement) return send({ error: "no such settlement" }, 404);
      if (settlementRoute[2] && method === "POST") {
        const data = body();
        this.confirmBodies.push(data);
        if (data.signedXdr !== settlement.xdr) return send({ error: "envelope does not match intent" }, 422);
        settlement.status = "submitted";
        return send({ settlement: this.settlementDto(settlement) });
      }
      if (settlement.status === "submitted") {
        settlement.status = "confirmed";
        settlement.stellarTxHash = settlement.hash;
      }
      return send({ settlement: this.settlementDto(settlement) });
    }

    const groupRoute = /^\/api\/groups\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (groupRoute) {
      const group = this.groups.find((g) => g.id === groupRoute[1]);
      if (!group) return send({ error: "no such group" }, 404);
      switch (groupRoute[2] ?? "") {
        case "":
          return send({
            group: this.groupDto(group),
            members: group.memberUserIds.map((userId) => ({
              id: `mem-${group.id}-${userId}`,
              groupId: group.id,
              userId,
              role: userId === TEMI.id ? "admin" : "member",
              joinedAt: group.createdAt,
              user: userDto(userId),
            })),
            yourRole: "admin",
          });
        case "/expenses": {
          if (method !== "POST") return send({ expenses: group.expenses.map((e) => this.expenseDto(e)) });
          const data = body();
          this.expenseBodies.push(data);
          const shares = data.shares as { userId: string; amount?: string }[];
          const total = toStroops(String(data.amount));
          const custom = data.splitType === "custom";
          const expense: FakeExpense = {
            id: this.next("exp"),
            groupId: group.id,
            payerUserId: String(data.payerUserId ?? TEMI.id),
            title: String(data.title),
            amount: String(data.amount),
            splitType: custom ? "custom" : "equal",
            createdAt: new Date().toISOString(),
            shares: shares.map((s, i) => ({
              userId: s.userId,
              shareAmount: custom
                ? fromStroops(toStroops(String(s.amount ?? "0")))
                : fromStroops(
                    total / BigInt(shares.length) + (BigInt(i) < total % BigInt(shares.length) ? 1n : 0n)
                  ),
            })),
          };
          group.expenses.unshift(expense);
          return send({ expense: this.expenseDto(expense) }, 201);
        }
        case "/balances":
          return send({
            balances: group.memberUserIds.map((userId) => ({
              userId,
              user: userDto(userId),
              net: fromStroops(this.netOf(group, userId)),
              assetCode: "XLM",
            })),
            suggestions: [],
          });
        case "/settlements": {
          if (method !== "POST") return send({ settlements: group.settlements.map((s) => this.settlementDto(s)) });
          const data = body() as { toUserId: string; amount: string };
          this.settlementBodies.push(data);
          const to = userDto(data.toUserId);
          const memo = `MP:settle-${this.seq + 1}`;
          const { xdr, hash } = paymentEnvelope(
            TEMI.stellarPublicKey,
            to.stellarPublicKey,
            fromStroops(toStroops(data.amount)),
            memo
          );
          const settlement: FakeSettlement = {
            id: this.next("stl"),
            groupId: group.id,
            fromUserId: TEMI.id,
            toUserId: data.toUserId,
            amount: data.amount,
            memo,
            status: "pending",
            stellarTxHash: null,
            xdr,
            hash,
            createdAt: new Date().toISOString(),
          };
          group.settlements.push(settlement);
          return send({ settlement: this.settlementDto(settlement), xdr, networkPassphrase: NETWORK_PASSPHRASE }, 201);
        }
        case "/ledger":
          return send({ entries: [], nextCursor: null });
        case "/activity":
          return send({ activities: [] });
      }
    }

    this.unmatched.push(`${method} ${path}`);
    return send({ error: `unhandled in e2e fake: ${method} ${path}` }, 404);
  }
}

/** A bearer token the app's expiry watcher accepts (it reads `exp`). */
function sessionToken(): string {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: TEMI.id, exp: Math.floor(Date.now() / 1000) + 3600 })}.e2e`;
}

/** Horizon: funded XLM accounts; transactions are confirmed through the API. */
async function installHorizon(page: Page): Promise<void> {
  await page.route(/^https:\/\/horizon(-testnet)?\.stellar\.org\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (/^\/accounts\//.test(path)) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ balances: [{ asset_type: "native", balance: "1000.0000000" }] }),
      });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
}

/**
 * The sign-in page's server HTML and first client render disagree and React
 * recovers on the client; that is pre-existing and not part of this journey.
 */
function isKnownLoginHydrationError(message: string, url: string): boolean {
  const onLogin = new URL(url).pathname === "/login";
  return onLogin && (/hydrat/i.test(message) || /Minified React error #(418|423|425)\b/.test(message));
}

async function setUp(page: Page) {
  const api = new FakeMergePay();
  await installFreighter(page);
  // Most recently registered route wins: third parties are refused first,
  // then Horizon, then the same-origin API.
  await page.route(/^https?:\/\/(?!(localhost|127\.0\.0\.1)[:/])/, (route) => route.abort());
  await installHorizon(page);
  await page.route(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\//, (route) => api.dispatch(route));
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    if (isKnownLoginHydrationError(error.message, page.url())) return;
    pageErrors.push(`${new URL(page.url()).pathname}: ${error.message}`);
  });
  return { api, pageErrors };
}

const balanceRow = (page: Page, userId: string) =>
  page.locator(`[data-testid="balance-row"][data-user-id="${userId}"]`);

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

test.describe("complete expense splitting and settlement workflow (#839)", () => {
  test("creates a group, adds a custom-split expense, and settles the resulting debt", async ({ page }) => {
    const { api, pageErrors } = await setUp(page);

    // -- sign in: connect → SEP-10 challenge → sign → verify --------------------
    await page.goto("/login");
    await page.getByTestId("login-connect").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // -- create the group (client-side navigation: the token lives in memory) ---
    await page.locator("aside").getByRole("link", { name: "Groups" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await page.getByTestId("groups-create").click();
    const createDialog = page.getByRole("dialog", { name: "New group" });
    await createDialog.getByLabel("Group name").fill("Abuja weekend");
    await createDialog.getByLabel("Description (optional)").fill("Hotel and dinners");
    await page.getByTestId("create-group-confirm").click();
    await expect(page).toHaveURL(/\/groups\/grp-1(?:\?.*)?$/);
    await expect(page.getByTestId("group-title")).toHaveText("Abuja weekend");
    await expect(createDialog).toHaveCount(0);
    expect(api.groupBodies).toEqual([{ name: "Abuja weekend", description: "Hotel and dinners" }]);

    // Ada pays for the hotel from her own device, split equally (150 / 150).
    api.recordEqualExpenseBy("grp-1", ADA.id, "Hotel", "300");

    // -- add an expense with a custom split ----------------------------------------
    await page.getByTestId("group-add-expense").click();
    const expenseDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expenseDialog.getByLabel("Title").fill("Dinner");
    await expenseDialog.getByLabel("Amount", { exact: true }).fill("90");
    await expenseDialog.getByRole("radio", { name: "Exact amounts" }).click();
    await expect(expenseDialog.getByRole("radio", { name: "Exact amounts" })).toHaveAttribute("aria-checked", "true");
    await expenseDialog.locator(`#split-custom-${TEMI.id}`).fill("30");
    await expenseDialog.locator(`#split-custom-${ADA.id}`).fill("60");
    await page.getByTestId("add-expense-confirm").click();
    await expect(expenseDialog).toHaveCount(0);

    // The wire body carries the custom shares exactly as typed.
    expect(api.expenseBodies).toHaveLength(1);
    expect(api.expenseBodies[0]).toMatchObject({ title: "Dinner", amount: "90", assetCode: "XLM", splitType: "custom" });
    const sentShares = api.expenseBodies[0].shares as { userId: string; amount: string }[];
    expect(sentShares.map((s) => [s.userId, toStroops(s.amount)])).toEqual([
      [TEMI.id, toStroops("30")],
      [ADA.id, toStroops("60")],
    ]);

    // Both expenses are listed once the group refreshes.
    const cards = page.getByTestId("expense-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: "Dinner" })).toContainText("90.00 XLM");
    await expect(cards.filter({ hasText: "Hotel" })).toContainText("300.00 XLM");

    // -- balances -------------------------------------------------------------------
    // Temi paid 90 and owes 30 + 150 → -90; Ada paid 300 and owes 60 + 150 → +90.
    await expect(balanceRow(page, TEMI.id)).toContainText("-90.00 XLM");
    await expect(balanceRow(page, ADA.id)).toContainText("+90.00 XLM");

    const yours = page.locator(`[data-testid="settlement-path"][data-from-user-id="${TEMI.id}"]`);
    await expect(yours).toHaveCount(1);
    await expect(yours).toContainText("Ada");
    await expect(yours).toContainText("90.00 XLM");

    // -- initiate the settlement --------------------------------------------------------
    await yours.getByRole("button", { name: "Settle" }).click();
    const modal = page.getByRole("dialog", { name: "Settle up with Ada" });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("90.00 XLM");
    await modal.getByRole("button", { name: /confirm & sign/i }).click();
    await expect(modal.getByText("Settled!")).toBeVisible({ timeout: 30_000 });

    // One intent for the right person and amount; Freighter signed exactly the
    // envelope the API issued, and the API got it back.
    expect(api.settlementBodies).toHaveLength(1);
    expect(api.settlementBodies[0]).toMatchObject({ toUserId: ADA.id, assetCode: "XLM" });
    expect(toStroops(String(api.settlementBodies[0].amount))).toBe(toStroops("90"));
    const issued = api.groups[0].settlements[0];
    const signed = await page.evaluate(() => (window as unknown as { __signed?: string[] }).__signed ?? []);
    expect(signed.at(-1)).toBe(issued.xdr);
    expect(api.confirmBodies).toEqual([{ signedXdr: issued.xdr }]);

    // -- afterwards: the debt is cleared -----------------------------------------------
    await modal.getByRole("button", { name: "Done" }).click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId("settlement-path")).toHaveCount(0);

    expect(api.unmatched, `unhandled API calls: ${api.unmatched.join(", ")}`).toEqual([]);
    expect(pageErrors, `uncaught errors:\n${pageErrors.join("\n")}`).toEqual([]);
  });
});
