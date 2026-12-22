import { expect, test } from "./fixtures/mergepay";

/**
 * Core journey, start to finish (#1025): the landing page loads, the wallet
 * prompt signs in through the mocked Freighter + fake API (no live network),
 * and the user reaches group creation, is stopped by inline validation, then
 * creates a group and lands on it. A mobile pass checks the nav drawer.
 *
 * Run just this file: `npx playwright test e2e/core-flow-landing-to-group.spec.ts`
 */
test.describe.configure({ timeout: 120_000 });

test.describe("landing → wallet prompt → group creation (#1025)", () => {
  test("walks the core flow with validation on the way", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    // 1. Landing page renders.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/mergepay/i);

    // 2. Wallet connect prompt.
    await page.locator('header a[href="/login"]').click();
    await expect(page).toHaveURL(/\/login$/);
    const connect = page.getByTestId("login-connect");
    await expect(connect).toHaveText(/connect freighter/i);
    await connect.click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // 3. Navigate to group creation (client-side: the token lives in memory).
    await page.locator("aside").getByRole("link", { name: "Groups" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await page.getByTestId("groups-create").click();
    const dialog = page.getByRole("dialog", { name: "New group" });
    await expect(dialog).toBeVisible();

    // 4. An empty submit is blocked with an inline error.
    await page.getByTestId("create-group-confirm").click();
    await expect(dialog.getByRole("alert")).toContainText(/at least 2 characters/i);
    await expect(dialog.getByLabel("Group name")).toHaveAttribute("aria-invalid", "true");

    // 5. A valid group is created and opened.
    await dialog.getByLabel("Group name").fill("Abuja flatmates");
    await page.getByTestId("create-group-confirm").click();
    // The fake API names created groups grp-e2e-<n> (e2e/fixtures/mergepay.ts).
    await expect(page).toHaveURL(/\/groups\/grp-e2e-1(\?[^#]*)?$/);
    await expect(page.getByTestId("group-title")).toHaveText("Abuja flatmates");
    await expect(dialog).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });
});

test.describe("mobile navigation drawer (#1025)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens from the header with its state exposed and navigates", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("login-connect").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Located by attribute: once the aria-modal drawer is open, role queries
    // treat the header behind it as hidden, so a role locator stops matching.
    const toggle = page.locator('header button[aria-controls="app-mobile-nav"]');
    await expect(toggle).toHaveAccessibleName("Open menu");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    const drawer = page.getByRole("dialog", { name: "Navigation menu" });
    await expect(drawer).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(drawer.locator('a[aria-current="page"]')).toHaveAttribute("href", "/dashboard");

    await drawer.getByRole("link", { name: /groups/i }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(drawer).toBeHidden();
  });
});
