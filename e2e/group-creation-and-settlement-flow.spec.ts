import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * Group creation → member invitation → shared expense → balance calculation
 * (#938).
 *
 * Drives the real UI against a stateful, fully offline mock of the MergePay
 * API and the Freighter extension, so the run is deterministic in CI:
 *
 * 1. Sign in through the mocked Freighter SEP-10 handshake.
 * 2. Create a group and land on its detail page.
 * 3. Generate a member invite from the invite dialog.
 * 4. Record a shared expense split equally between Alice and Bob.
 * 5. See the net balances update (Alice +50 XLM, Bob -50 XLM).
 *
 * After sign-in everything navigates client-side: the session token is
 * memory-only, and a full page load would drop it.
 */

const NETWORK_ALIASES: Record<string, "public" | "testnet"> = {
  public: "public",
  pubnet: "public",
  mainnet: "public",
  testnet: "testnet",
  test: "testnet",
};

/** Must match the network the app under test was built for (see ci.yml). */
const NETWORK: "public" | "testnet" =
  NETWORK_ALIASES[
    (process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "").trim().toLowerCase()
  ] ?? "public";

const NETWORK_PASSPHRASE =
  NETWORK === "testnet"
    ? "Test SDF Network ; September 2015"
    : "Public Global Stellar Network ; September 2015";
const NETWORK_NAME = NETWORK === "testnet" ? "Testnet" : "Public";
const NETWORK_URL =
  NETWORK === "testnet"
    ? "https://horizon-testnet.stellar.org"
    : "https://horizon.stellar.org";

const NOW = "2026-10-01T09:00:00.000Z";

const ALICE = {
  id: "user-alice",
  stellarPublicKey: "GBLI7JERBEGKK3DLZNR7B2TNGDNNUMX5X5R5JCS3TODZNCKJA7W6KG7M",
  displayName: "Alice",
  avatarUrl: null,
  createdAt: NOW,
};

const BOB = {
  id: "user-bob",
  stellarPublicKey: "GCEW4M2WOHOJ4IJA76QVSHEPG7W5VEZFE7KQKZ3IV4TQZH2YC4ARO4YC",
  displayName: "Bob",
  avatarUrl: null,
  createdAt: NOW,
};

const GROUP = {
  id: "group-tokyo-1",
  name: "Trip to Tokyo",
  description: "Expenses for the Tokyo trip",
  createdByUserId: ALICE.id,
  treasuryEnabled: false,
  treasuryAccountPublicKey: null,
  treasuryRequiredSigners: null,
  archived: false,
  createdAt: NOW,
};

const INVITE_CODE = "TOKYO2026";
const INVITE_URL = `http://localhost:3000/join/${INVITE_CODE}`;

const EXPENSE = {
  id: "expense-hotel-1",
  groupId: GROUP.id,
  payerUserId: ALICE.id,
  payer: ALICE,
  title: "Hotel",
  description: null,
  amount: "100",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal" as const,
  memo: null,
  receiptUrl: null,
  createdAt: NOW,
  shares: [
    {
      id: "share-alice",
      expenseId: "expense-hotel-1",
      userId: ALICE.id,
      user: ALICE,
      shareAmount: "50",
      status: "pending" as const,
    },
    {
      id: "share-bob",
      expenseId: "expense-hotel-1",
      userId: BOB.id,
      user: BOB,
      shareAmount: "50",
      status: "pending" as const,
    },
  ],
};

interface MockState {
  groupCreated: boolean;
  expenseCreated: boolean;
  createdGroup: unknown;
  createdInvite: unknown;
  createdExpense: unknown;
}

function members() {
  return [
    {
      id: "member-alice",
      groupId: GROUP.id,
      userId: ALICE.id,
      role: "admin" as const,
      joinedAt: NOW,
      user: ALICE,
    },
    {
      id: "member-bob",
      groupId: GROUP.id,
      userId: BOB.id,
      role: "member" as const,
      joinedAt: NOW,
      user: BOB,
    },
  ];
}

function balances(state: MockState) {
  const settled = state.expenseCreated;
  return {
    balances: [
      { userId: ALICE.id, user: ALICE, net: settled ? "50" : "0", assetCode: "XLM" },
      { userId: BOB.id, user: BOB, net: settled ? "-50" : "0", assetCode: "XLM" },
    ],
    suggestions: settled
      ? [
          {
            fromUserId: BOB.id,
            from: BOB,
            toUserId: ALICE.id,
            to: ALICE,
            amount: "50",
            assetCode: "XLM",
            assetIssuer: null,
          },
        ]
      : [],
  };
}

/** Stand in for the Freighter extension's postMessage protocol. */
async function mockFreighterWallet(page: Page): Promise<void> {
  await page.addInitScript(
    ({ publicKey, networkPassphrase, network, networkName, networkUrl }) => {
      (window as unknown as Record<string, unknown>)["freighter"] = true;

      window.addEventListener("message", (event) => {
        const data = event.data as {
          source?: string;
          messageId?: string;
          type?: string;
          transactionXdr?: string;
        };
        if (!data || data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;

        const reply = (payload: Record<string, unknown>) =>
          window.postMessage(
            {
              source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
              messagedId: data.messageId,
              ...payload,
            },
            "*"
          );

        switch (data.type) {
          case "REQUEST_CONNECTION_STATUS":
            return reply({ isConnected: true });
          case "REQUEST_ALLOWED":
          case "REQUEST_ALLOWED_STATUS":
          case "SET_ALLOWED_STATUS":
            return reply({ isAllowed: true });
          case "REQUEST_ACCESS":
          case "REQUEST_PUBLIC_KEY":
            return reply({ publicKey });
          case "REQUEST_NETWORK":
          case "REQUEST_NETWORK_DETAILS":
            return reply({
              network,
              networkDetails: { network, networkName, networkUrl, networkPassphrase },
            });
          case "SUBMIT_TRANSACTION":
            return reply({
              signedTransaction: String(data.transactionXdr ?? ""),
              signerAddress: publicKey,
            });
          default:
            return reply({
              apiError: { code: -1, message: `Unhandled Freighter request: ${String(data.type)}` },
            });
        }
      });
    },
    {
      publicKey: ALICE.stellarPublicKey,
      networkPassphrase: NETWORK_PASSPHRASE,
      network: NETWORK.toUpperCase(),
      networkName: NETWORK_NAME,
      networkUrl: NETWORK_URL,
    }
  );
}

/** A stateful mock of the MergePay API: later reads reflect earlier writes. */
async function mockApi(page: Page): Promise<MockState> {
  const state: MockState = {
    groupCreated: false,
    expenseCreated: false,
    createdGroup: null,
    createdInvite: null,
    createdExpense: null,
  };

  await page.route("**/api/**", async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    // Session: the SEP-10 sign-in flow.
    if (path === "/api/auth/challenge") {
      return json({ transaction: "e2e-sep10-challenge-xdr", networkPassphrase: NETWORK_PASSPHRASE });
    }
    if (path === "/api/auth/verify" || path === "/api/auth/refresh") {
      return json({ token: "e2e-mock-jwt", user: ALICE });
    }
    if (path === "/api/me") return json({ user: ALICE });

    // Groups.
    if (path === "/api/groups" && method === "POST") {
      state.groupCreated = true;
      state.createdGroup = request.postDataJSON();
      return json({ group: GROUP }, 201);
    }
    if (path === "/api/groups") {
      return json({
        groups: state.groupCreated
          ? [{ ...GROUP, memberCount: 2, yourNet: "0", netAssetCode: "XLM" }]
          : [],
      });
    }
    if (path === `/api/groups/${GROUP.id}`) {
      return json({ group: GROUP, members: members(), yourRole: "admin" });
    }

    // Member invitation.
    if (path === `/api/groups/${GROUP.id}/invite` && method === "POST") {
      state.createdInvite = request.postDataJSON();
      return json(
        {
          invite: {
            id: "invite-1",
            groupId: GROUP.id,
            code: INVITE_CODE,
            url: INVITE_URL,
            expiresAt: null,
            maxUses: null,
            uses: 0,
            createdAt: NOW,
          },
        },
        201
      );
    }

    // Expenses and the balances they produce.
    if (path === `/api/groups/${GROUP.id}/expenses` && method === "POST") {
      state.expenseCreated = true;
      state.createdExpense = request.postDataJSON();
      return json({ expense: EXPENSE }, 201);
    }
    if (path === `/api/groups/${GROUP.id}/expenses`) {
      return json({ expenses: state.expenseCreated ? [EXPENSE] : [] });
    }
    if (path === `/api/groups/${GROUP.id}/balances`) return json(balances(state));
    if (path === `/api/groups/${GROUP.id}/ledger`) return json({ entries: [], nextCursor: null });
    if (path === `/api/groups/${GROUP.id}/activity`) return json({ activities: [] });

    // App shell reads.
    if (path === "/api/history") {
      return json({ expenses: [], settlements: [], nextCursor: null });
    }
    if (path === "/api/anchors") return json({ anchors: [] });
    if (path === "/api/anchors/sessions") return json({ sessions: [] });

    return route.fulfill({ status: 204 });
  });

  return state;
}

test.describe.configure({ timeout: 120_000 });

test.describe("Group creation, member invitation, expense and balance flow (#938)", () => {
  test("creates a group, invites a member, records a shared expense and updates balances", async ({
    page,
  }) => {
    await mockFreighterWallet(page);
    const state = await mockApi(page);

    // 1. Sign in through the mocked wallet.
    await page.goto("/login");
    await page.getByTestId("login-connect").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // 2. Create the group from the Groups page.
    await page.locator("aside").getByRole("link", { name: "Groups" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(page.getByRole("heading", { name: "Your Groups" })).toBeVisible();

    await page.getByTestId("groups-create").click();
    const createDialog = page.getByRole("dialog", { name: "New group" });
    await expect(createDialog).toBeVisible();
    await createDialog.getByLabel("Group name").fill(GROUP.name);
    await createDialog.getByLabel("Description (optional)").fill(GROUP.description);
    await page.getByTestId("create-group-confirm").click();

    // Redirected to the new group's detail page.
    await expect(page).toHaveURL(new RegExp(`/groups/${GROUP.id}(?:\\?.*)?$`));
    await expect(page.getByRole("heading", { level: 1, name: GROUP.name })).toBeVisible();
    expect(state.createdGroup).toEqual({ name: GROUP.name, description: GROUP.description });

    // 3. Invite a member.
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    const inviteDialog = page.getByRole("dialog", { name: /^Invite/ });
    await expect(inviteDialog).toBeVisible();
    await inviteDialog.getByRole("button", { name: "Generate invite" }).click();
    await expect(inviteDialog.locator("code", { hasText: INVITE_CODE })).toBeVisible();
    await expect(inviteDialog.getByRole("textbox").first()).toHaveValue(INVITE_URL);
    expect(state.createdInvite).not.toBeNull();
    await inviteDialog.getByRole("button", { name: "Done" }).click();
    await expect(inviteDialog).toBeHidden();

    // Balances start even.
    const aliceRow = page.locator(`[data-testid="balance-row"][data-user-id="${ALICE.id}"]`);
    const bobRow = page.locator(`[data-testid="balance-row"][data-user-id="${BOB.id}"]`);
    await expect(aliceRow).toContainText(ALICE.displayName);
    await expect(bobRow).toContainText(BOB.displayName);

    // 4. Record a shared expense, split equally.
    await page.getByTestId("group-add-expense").click();
    const expenseDialog = page.getByRole("dialog", { name: /add expense/i });
    await expect(expenseDialog).toBeVisible();
    await expenseDialog.getByLabel(/^title$/i).fill(EXPENSE.title);
    await expenseDialog.getByLabel(/^amount$/i).fill(EXPENSE.amount);
    await page.getByTestId("add-expense-confirm").click();
    await expect(expenseDialog).toBeHidden();
    expect(state.createdExpense).toMatchObject({ title: EXPENSE.title });

    // The expense is listed.
    await expect(page.getByText(EXPENSE.title).first()).toBeVisible();

    // 5. Balances reflect the split: Alice is owed 50 XLM, Bob owes 50 XLM.
    await expect(page.getByRole("heading", { name: "Net balances", exact: true })).toBeVisible();
    await expect(aliceRow).toContainText("+50.00 XLM");
    await expect(bobRow).toContainText("-50.00 XLM");
  });
});
