import { expect, test as base, type Page } from "@playwright/test";
import { test as authTest } from "./fixtures/mergepay";

/**
 * Mobile viewport smoke tests covering landing page responsiveness,
 * route-protection redirects, and mobile navigation drawer behavior (#1001).
 */

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

base.describe("mobile public landing and route guards", () => {
  base.use({ viewport: { width: 390, height: 844 } });

  base("renders landing page without horizontal overflow on mobile", async ({ page }) => {
    const pageErrors = trackPageErrors(page);

    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toContainText(/mergepay/i);
    await expect(page.locator("header").first()).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  base("redirects protected routes to /login on mobile viewports", async ({ page }) => {
    for (const protectedPath of ["/dashboard", "/groups", "/history", "/settings"]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
    }
  });
});

authTest.describe("mobile authenticated navigation drawer", () => {
  authTest.use({ viewport: { width: 390, height: 844 } });

  authTest("opens mobile navigation drawer, dismisses with Escape, and navigates", async ({
    page,
    api,
  }) => {
    const pageErrors = trackPageErrors(page);
    api.seedGroup("Mobile Squad");

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);

    const openMenuButton = page.getByRole("button", { name: /open navigation menu/i });
    await expect(openMenuButton).toBeVisible();
    await openMenuButton.click();

    const drawer = page.getByRole("dialog", { name: /navigation menu/i });
    await expect(drawer).toBeVisible();

    // Pressing Escape must dismiss the mobile drawer.
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // Reopen drawer and navigate to Groups.
    await openMenuButton.click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: /^groups$/i }).click();

    await expect(page).toHaveURL(/\/groups$/);
    await expect(drawer).toBeHidden();
    await expect(page.getByText("Mobile Squad")).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});

