import { expect, test } from "@playwright/test";

// Default build, REPORTING_SHOW unset: Reporting does not exist for anyone (shadow mode: the hub ingests, nothing is shown).
test.describe("Reporting switched off (default)", () => {
  test("/reporting is not found and the navigation has no Reporting link", async ({ page }) => {
    const response = await page.goto("/reporting");
    await expect(page.getByRole("heading", { name: "Reporting" })).toHaveCount(0);
    await expect(page.getByText(/This page could not be found/i)).toBeVisible();
    expect(response?.status() === 404 || response?.status() === 200).toBe(true);
    await page.goto("/financials");
    await expect(page.getByRole("link", { name: "Financials" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Reporting" })).toHaveCount(0);
  });
});
