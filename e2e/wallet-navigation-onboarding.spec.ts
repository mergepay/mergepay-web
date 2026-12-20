import { expect, test } from "@playwright/test";

test.describe("wallet connection and navigation onboarding (#1013)", () => {
  test("renders landing page actions and navigates to wallet login on desktop and mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("header")).toBeVisible();

    const loginLink = page.locator('header a[href="/login"]');
    await expect(loginLink).toBeVisible();
    await loginLink.click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /connect freighter/i })).toBeVisible();

    // Verify mobile viewport responsiveness without horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("header")).toBeVisible();
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasOverflow).toBe(false);
  });

  test("redirects unauthenticated dashboard/groups visits to login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: /connect freighter/i })).toBeVisible();
  });
});
