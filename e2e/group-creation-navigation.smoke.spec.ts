import { expect, test, type Page } from "@playwright/test";

const NETWORK_PASSPHRASE = "Public Global Stellar Network ; September 2015";
const ALICE = {
  id: "user-1",
  stellarPublicKey: "GABXOT2RNLXHLFE5B7CCAVJ3Z567K3TALIA3567DI2XAXVBGWHXC2CVF",
  displayName: "Alice Stellar",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function sessionToken(userId: string): string {
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

async function mockApi(page: Page) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (url.origin !== "http://localhost:3000" && !url.hostname.includes("localhost")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }
    if (path === "/api/health") return json(200, { status: "ok", uptime: 1, timestamp: new Date().toISOString(), dependencies: { api: "ok", stellar: "ok" } });
    if (path === "/api/me") return json(200, { user: ALICE });
    if (path === "/api/auth/challenge") return json(200, { transaction: "xdr", networkPassphrase: NETWORK_PASSPHRASE });
    if (path === "/api/auth/verify" || path === "/api/auth/refresh") return json(200, { token: sessionToken(ALICE.id), user: ALICE });
    if (path === "/api/auth/logout") return json(200, { ok: true });
    if (path === "/api/anchors") return json(200, { anchors: [] });
    if (path === "/api/groups" && req.method() === "GET") return json(200, { groups: [] });
    if (path === "/api/groups" && req.method() === "POST") {
      const body = req.postDataJSON() as { name: string; description?: string };
      return json(201, {
        group: {
          id: "grp-smoke-1",
          name: body.name,
          description: body.description ?? null,
          createdByUserId: ALICE.id,
          treasuryEnabled: false,
          treasuryAccountPublicKey: null,
          treasuryRequiredSigners: null,
          archived: false,
          createdAt: "2026-02-01T09:00:00.000Z",
          members: [{ userId: ALICE.id, role: "admin", joinedAt: "2026-02-01T09:00:00.000Z" }],
        },
      });
    }
    if (path === "/api/groups/grp-smoke-1") {
      return json(200, {
        group: {
          id: "grp-smoke-1",
          name: "Smoke Group",
          description: "desc",
          createdByUserId: ALICE.id,
          treasuryEnabled: false,
          treasuryAccountPublicKey: null,
          treasuryRequiredSigners: null,
          archived: false,
          createdAt: "2026-02-01T09:00:00.000Z",
          members: [{ userId: ALICE.id, role: "admin", joinedAt: "2026-02-01T09:00:00.000Z", user: ALICE }],
          expenses: [],
          inviteCodes: [],
        },
      });
    }
    if (/^\/api\/groups\/grp-smoke-1\/(expenses|balances|ledger|activity)$/.test(path)) {
      if (path.endsWith("/balances")) return json(200, { balances: [], suggestions: [] });
      if (path.endsWith("/ledger")) return json(200, { entries: [], nextCursor: null });
      if (path.endsWith("/activity")) return json(200, { activities: [] });
      return json(200, { expenses: [] });
    }
    // allow next assets/navigation
    if (!path.startsWith("/api/")) return route.continue();
    return json(404, { error: "not_found" });
  });
}

async function mockFreighter(page: Page) {
  await page.addInitScript(({ pubkey, passphrase }) => {
    (window as any).__freighter = { pubkey, passphrase };
    window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || data.source !== "@stellar/freighter-api") return;
      const reply = (payload: unknown) =>
        window.postMessage({ source: "@stellar/freighter-api", messagedId: data.messagedId, ...((payload as object) ?? {}) }, "*");
      const f = (window as any).__freighter;
      if (data.type === "FREIGHTER_API_REQUEST_ACCESS") return reply({ accessGranted: true, address: f.pubkey });
      if (data.type === "FREIGHTER_API_GET_ADDRESS") return reply({ address: f.pubkey });
      if (data.type === "FREIGHTER_API_GET_NETWORK_DETAILS") return reply({ network: "PUBLIC", networkPassphrase: passphrase });
      if (data.type === "FREIGHTER_API_SIGN_MESSAGE") return reply({ signedMessage: Buffer.from("signed").toString("base64"), signerAddress: f.pubkey });
      if (data.type === "FREIGHTER_API_SIGN_AUTH_ENTRY" || data.type === "FREIGHTER_API_SIGN_TRANSACTION") return reply({ signedAuthEntry: data.authEntry, signedTxXdr: data.transactionXdr || data.xdr, signerAddress: f.pubkey });
      return reply({ error: "Unsupported" });
    });
  }, { pubkey: ALICE.stellarPublicKey, passphrase: NETWORK_PASSPHRASE });
}

test.describe("group creation and navigation smoke (#1057)", () => {
  test("home renders, navigates to groups, and opens group creation modal", async ({ page }) => {
    await mockFreighter(page);
    await mockApi(page);

    await page.goto("/");
    await expect(page.getByRole("link", { name: /launch app/i }).first()).toBeVisible();

    await page.goto("/login");
    await expect(page.getByRole("button", { name: /connect freighter/i })).toBeVisible();
    await page.getByRole("button", { name: /connect freighter/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/groups");
    await expect(page.getByRole("heading", { name: /groups/i })).toBeVisible();

    await page.getByRole("button", { name: /create a group/i }).first().click();
    await expect(page.getByRole("dialog", { name: /create a group/i })).toBeVisible();
    await expect(page.getByLabel(/group name/i)).toBeVisible();

    await page.getByLabel(/group name/i).fill("Smoke Group");
    await page.getByRole("button", { name: /^create$/i }).click();

    await expect(page).toHaveURL(/\/groups\/grp-smoke-1/);
    await expect(page.getByRole("heading", { name: "Smoke Group" })).toBeVisible();
  });
});
