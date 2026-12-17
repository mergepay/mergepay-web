import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * End-to-end test suite for Freighter wallet authentication and onboarding flow.
 * 
 * Verifies:
 * - Visiting the landing page and navigating to login/connect.
 * - Connecting via Freighter with a mocked extension response.
 * - Completing SEP-10 authentication (challenge, signature, session creation).
 * - Successful redirection to the dashboard.
 */

test.describe.configure({ timeout: 60_000 });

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

const MOCK_PUBLIC_KEY = "GBDIT4GPLGXKTQH2O2UYV7XKZPFT2OQ3GQ3H4J6B7Y5XGQY3UHMDXRUB";

const MOCK_USER = {
  id: "user-onboard-1",
  stellarPublicKey: MOCK_PUBLIC_KEY,
  displayName: "Onboarding Tester",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function sessionToken(): string {
  const b64 = (v: object) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: MOCK_USER.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.signature`;
}

async function mockFreighter(page: Page): Promise<void> {
  const wallet = {
    publicKey: MOCK_PUBLIC_KEY,
    networkPassphrase: NETWORK_PASSPHRASE,
    network: NETWORK.toUpperCase(),
    networkName: NETWORK === "testnet" ? "Testnet" : "Public",
    networkUrl:
      NETWORK === "testnet"
        ? "https://horizon-testnet.stellar.org"
        : "https://horizon.stellar.org",
  };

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
        const { messageId, type } = data;
        let payload: Record<string, unknown> = {};
        switch (type) {
          case "REQUEST_CONNECTION_STATUS":
            payload = { isConnected: true };
            break;
          case "REQUEST_ALLOWED_STATUS":
          case "SET_ALLOWED_STATUS":
            payload = { isAllowed: true };
            break;
          case "REQUEST_ACCESS":
          case "REQUEST_PUBLIC_KEY":
            payload = { publicKey };
            break;
          case "REQUEST_NETWORK":
            payload = { network };
            break;
          case "REQUEST_NETWORK_DETAILS":
            payload = {
              networkDetails: {
                network,
                networkName,
                networkUrl,
                networkPassphrase,
                sorobanRpcUrl: null,
              },
            };
            break;
          case "SUBMIT_TRANSACTION":
          case "SIGN_TRANSACTION":
            payload = { signedTransaction: String(data.transactionXdr ?? "") };
            break;
          default:
            return;
        }
        window.postMessage(
          { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: messageId, ...payload },
          "*"
        );
      });
    },
    wallet
  );
}

test.describe("Freighter wallet authentication and onboarding flow", () => {
  test("visits landing page, connects wallet via Freighter, completes SEP-10 auth, and verifies dashboard redirection", async ({
    page,
  }) => {
    await mockFreighter(page);

    // Intercept API calls to mock authentication and session state
    await page.route("**/api/**", async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const method = request.method();

      const json = (body: unknown, status = 200) =>
        route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(body),
        });

      if (path === "/api/health") {
        return json({ status: "ok", timestamp: new Date().toISOString() });
      }

      if (path === "/api/auth/challenge" && method === "POST") {
        return json({
          transaction: "AAAAAgAAAAA=",
          networkPassphrase: NETWORK_PASSPHRASE,
        });
      }

      if (path === "/api/auth/verify" && method === "POST") {
        return json({
          token: sessionToken(),
          user: MOCK_USER,
        });
      }

      if (path === "/api/me") {
        return json({ user: MOCK_USER });
      }

      if (path === "/api/groups") {
        return json({ groups: [] });
      }

      return json({ error: "Not found" }, 404);
    });

    // 1. Visit landing page
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);

    // 2. Navigate to login / connect page
    const loginLink = page.locator('header a[href="/login"], a:has-text("Sign In"), a:has-text("Connect")').first();
    if (await loginLink.isVisible()) {
      await loginLink.click();
    } else {
      await page.goto("/login");
    }
    await expect(page).toHaveURL(/\/login$/);

    // 3. Verify connect button and trigger connection / authentication
    const connectButton = page.getByRole("button", { name: /connect freighter/i });
    await expect(connectButton).toBeVisible();
    await connectButton.click();

    // 4. Verify successful onboarding & redirection to dashboard
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /dashboard|welcome|groups/i })).toBeVisible();
  });
});
