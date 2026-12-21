import { expect, test, type Page } from "@playwright/test";

const NETWORK_ALIASES: Record<string, "public" | "testnet"> = {
  public: "public",
  pubnet: "public",
  mainnet: "public",
  testnet: "testnet",
  test: "testnet",
};

const NETWORK: "public" | "testnet" =
  NETWORK_ALIASES[
    (process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "").trim().toLowerCase()
  ] ?? "public";

const NETWORK_PASSPHRASE =
  NETWORK === "testnet"
    ? "Test SDF Network ; September 2015"
    : "Public Global Stellar Network ; September 2015";

const ALICE = {
  id: "user-alice",
  stellarPublicKey: "GBLI7JERBEGKK3DLZNR7B2TNGDNNUMX5X5R5JCS3TODZNCKJA7W6KG7M",
  displayName: "Alice",
  avatarUrl: null as string | null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function sessionToken(): string {
  const b64 = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: ALICE.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.e2e-signature`;
}

function groupDto(group: { id: string; name: string; description: string | null; createdAt: string }) {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    createdByUserId: ALICE.id,
    treasuryEnabled: false,
    treasuryAccountPublicKey: null,
    treasuryRequiredSigners: null,
    archived: false,
    createdAt: group.createdAt,
  };
}

async function mockFreighter(page: Page) {
  await page.addInitScript(
    ({
      publicKey,
      network,
      networkName,
      networkUrl,
      networkPassphrase,
    }: {
      publicKey: string;
      network: string;
      networkName: string;
      networkUrl: string;
      networkPassphrase: string;
    }) => {
      window.addEventListener("message", (event) => {
        if (event.source !== window) return;
        const request = event.data as Record<string, unknown> | null;
        if (request?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;

        const reply = (payload: Record<string, unknown>) =>
          window.postMessage(
            {
              source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
              messagedId: request.messageId,
              ...payload,
            },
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
            return reply({
              networkDetails: {
                network,
                networkName,
                networkUrl,
                networkPassphrase,
              },
            });
          case "SUBMIT_TRANSACTION":
            return reply({
              signedTransaction: request.transactionXdr,
              signerAddress: publicKey,
            });
          default:
            return reply({
              apiError: { code: -1, message: `Unhandled: ${String(request.type)}` },
            });
        }
      });
    },
    {
      publicKey: ALICE.stellarPublicKey,
      network: NETWORK,
      networkName: NETWORK === "testnet" ? "TESTNET" : "PUBLIC",
      networkUrl:
        NETWORK === "testnet"
          ? "https://horizon-testnet.stellar.org"
          : "https://horizon.stellar.org",
      networkPassphrase: NETWORK_PASSPHRASE,
    }
  );
}

async function mockApi(page: Page) {
  const groups: Array<{
    id: string;
    name: string;
    description: string | null;
    createdAt: string;
  }> = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(/\/$/, "");
    const send = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    if (path === "/api/health") return send({ status: "ok" });
    if (path === "/api/anchors") return send({ anchors: [] });
    if (path === "/api/me" && method === "GET") return send({ user: ALICE });

    if (path === "/api/auth/challenge" && method === "POST") {
      return send({
        transaction: "e2e-challenge-xdr",
        networkPassphrase: NETWORK_PASSPHRASE,
      });
    }
    if (path === "/api/auth/verify" && method === "POST") {
      const body = (await request.postDataJSON()) as { transaction?: string };
      if (!body.transaction) return send({ error: "no signature" }, 401);
      return send({ token: sessionToken(), user: ALICE });
    }
    if (path === "/api/auth/logout" && method === "POST") return send({ ok: true });

    if (path === "/api/groups") {
      if (method === "POST") {
        const body = (await request.postDataJSON()) as { name?: string; description?: string };
        const group = {
          id: `grp-${groups.length + 1}`,
          name: String(body.name ?? "").trim() || "Untitled",
          description: body.description?.trim() || null,
          createdAt: new Date().toISOString(),
        };
        groups.push(group);
        return send({ group: groupDto(group) }, 201);
      }
      return send({
        groups: groups.map((group) => ({
          ...groupDto(group),
          memberCount: 1,
          yourNet: "0",
          netAssetCode: "XLM",
        })),
      });
    }

    const groupMatch = /^\/api\/groups\/([^/]+)(\/.*)?$/.exec(path);
    if (groupMatch) {
      const group = groups.find((candidate) => candidate.id === groupMatch[1]);
      if (!group) return send({ error: "not found" }, 404);
      const section = groupMatch[2] ?? "";
      if (section === "") {
        return send({
          group: groupDto(group),
          members: [
            {
              id: `mem-${group.id}-${ALICE.id}`,
              groupId: group.id,
              userId: ALICE.id,
              role: "admin",
              joinedAt: group.createdAt,
              user: ALICE,
            },
          ],
          yourRole: "admin",
        });
      }
      if (section === "/expenses") return send({ expenses: [] });
      if (section === "/balances") return send({ balances: [], suggestions: [] });
      if (section === "/ledger") return send({ entries: [], nextCursor: null });
      if (section === "/activity") return send({ activities: [] });
    }

    return send({ error: `unhandled: ${method} ${path}` }, 404);
  });

  await page.route(/stellar\.org|coingecko\.com/, (route) => route.abort());
}

async function signIn(page: Page) {
  await page.goto("/login");
  await expect(page.getByTestId("login-connect")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("login-connect").click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe("group creation and navigation smoke (#1057)", () => {
  test("home renders, navigates to groups, and creates a group", async ({ page }) => {
    await mockFreighter(page);
    await mockApi(page);

    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/mergepay/i);
    await expect(page.locator("header nav")).toBeVisible();

    await signIn(page);

    await page.locator("aside").getByRole("link", { name: /groups/i }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(page.getByRole("heading", { level: 1, name: /your groups/i })).toBeVisible();

    await page.getByTestId("groups-create").click();
    const dialog = page.getByRole("dialog", { name: /new group/i });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/group name/i).fill("Smoke Group");

    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/api/groups") &&
          response.request().method() === "POST"
      ),
      dialog.getByTestId("create-group-confirm").click(),
    ]);

    await expect(page).toHaveURL(/\/groups\/grp-1(?:\?.*)?$/);
    await expect(page.getByRole("heading", { name: "Smoke Group" })).toBeVisible();
  });
});
