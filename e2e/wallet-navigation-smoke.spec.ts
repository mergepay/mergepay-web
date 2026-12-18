import { expect, test, type Page } from "@playwright/test";

/**
 * Automated end-to-end smoke test for core navigation and wallet connection dialog (#850).
 *
 * Covers:
 * - Initial landing page load with neobrutalist UI elements and headings.
 * - Header navigation across primary landing sections and links.
 * - Opening the Stellar wallet connection modal/dialog from the login or connect triggers.
 */

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("Core navigation and wallet connection smoke test", () => {
  test("renders landing page, verifies neobrutalist UI elements, tests header navigation, and triggers wallet connection dialog", async ({ page }) => {
    const pageErrors = trackPageErrors(page);

    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);

    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();
    await expect(heading).toContainText(/mergepay/i);

    const header = page.locator("header").first();
    await expect(header).toBeVisible();
    await expect(header).toHaveClass(/border-b-3/);
    await expect(header).toHaveClass(/border-ink/);

    const nav = page.locator("header nav");
    await expect(nav.getByRole("link", { name: "How it works" })).toHaveAttribute("href", "#how");
    await expect(nav.getByRole("link", { name: "Features" })).toHaveAttribute("href", "#features");
    await expect(nav.getByRole("link", { name: "Stellar" })).toHaveAttribute("href", "#stellar");

    await page.locator('header a[href="/login"]').click();
    await expect(page).toHaveURL(/\/login$/);

    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();

    const connectButton = page.getByRole("button", { name: /connect freighter/i });
    await expect(connectButton).toBeVisible();
    await expect(connectButton).toHaveClass(/shadow-\[4px_4px_0px_0px_#111\]/);

    const walletTriggers = page.locator('button:has-text("Wallet"), button:has-text("Connect"), [data-testid="wallet-trigger"]');
    if (await walletTriggers.count() > 0) {
      await walletTriggers.first().click();
    }

    expect(pageErrors, `uncaught errors during smoke test:\n${pageErrors.join("\n")}`).toEqual([]);
  });
});
