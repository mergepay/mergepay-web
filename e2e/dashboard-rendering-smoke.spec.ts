import { expect, type Page } from "@playwright/test";
import { test } from "./fixtures/mergepay";

/**
 * Authenticated dashboard rendering & core navigation smoke suite (#1001).
 *
 * Uses the offline MergePay Playwright fixture so every test runs cleanly
 * against a local Next.js build or dev server with zero external traffic.
 */

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("dashboard rendering smoke", () => {
  test("renders seeded groups and core navigation without runtime errors", async ({
    page,
    api,
  }) => {
    const pageErrors = trackPageErrors(page);
    api.seedGroup("Lisbon Trip");
    api.seedGroup("House Rent");

    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Lisbon Trip")).toBeVisible();
    await expect(page.getByText("House Rent")).toBeVisible();

    expect(pageErrors, `uncaught errors on "/dashboard":\n${pageErrors.join("\n")}`).toEqual([]);
  });

  test("navigates across core authenticated sections cleanly", async ({ page, api }) => {
    const pageErrors = trackPageErrors(page);
    api.seedGroup("Core Nav Group");

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole("link", { name: /^groups$/i }).first().click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(page.getByText("Core Nav Group")).toBeVisible();

    await page.getByRole("link", { name: /^history$/i }).first().click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByRole("link", { name: /^settings$/i }).first().click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});

