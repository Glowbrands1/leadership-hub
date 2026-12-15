import { expect, test } from "@playwright/test";

// Synthetic fixture data only (REPORTING_SHOW=on REPORTING_DATA_SOURCE=fixture). Run with `npm run test:e2e:reporting`.
test.describe("Reporting tab (fixture)", () => {
  test("Comp Report: as-of line, not-in-mapping count, company filter, no horizontal page scroll @mobile", async ({ page }, info) => {
    await page.goto("/reporting?tab=comp");
    await expect(page.getByRole("heading", { name: "Reporting", level: 1 })).toBeVisible();
    await expect(page.getByTestId("synthetic-banner")).toBeVisible();
    await expect(page.getByTestId("as-of")).toContainText("Oct 31, 2026");
    await expect(page.getByTestId("not-shown")).toContainText("Salons not shown: 1 (not in mapping)");
    await expect(page.getByTestId("data-table").getByText("Fixture Alpha")).toBeVisible();
    await page.getByLabel("Company").selectOption("Sample Partners");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByTestId("data-table").getByText("Fixture Delta")).toBeVisible();
    await expect(page.getByTestId("data-table").getByText("Fixture Alpha")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1); // the table scrolls inside its card, the page does not
    await page.screenshot({ path: `test-results/reporting-comp-${info.project.name}.png`, fullPage: true });
  });

  test("Sales Totals: previous day and MTD columns, averages labelled, unmapped salons listed @mobile", async ({ page }, info) => {
    await page.goto("/reporting?tab=sales");
    await expect(page.getByTestId("as-of")).toContainText("Nov 1, 2026");
    await expect(page.getByTestId("not-shown")).toContainText("Salons not shown: 2 (not in mapping)");
    await expect(page.getByText("Previous Day").first()).toBeVisible();
    await expect(page.getByText(/averages across the salons in the report, not totals/)).toBeVisible();
    await page.getByTestId("not-in-mapping").locator("summary").click();
    await expect(page.getByText("Fixture Unmapped West")).toBeVisible();
    await expect(page.getByTestId("last-failure")).toHaveCount(0); // the failure was older than the last success
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/reporting-sales-${info.project.name}.png`, fullPage: true });
  });

  test("Spa: no report yet shows the no-data state @mobile", async ({ page }, info) => {
    await page.goto("/reporting?tab=spa");
    await expect(page.getByTestId("no-data")).toContainText("No Spa report has arrived yet");
    await page.screenshot({ path: `test-results/reporting-spa-${info.project.name}.png`, fullPage: true });
  });

  test("navigation: Reporting sits before Financials and is a separate tab @mobile", async ({ page }) => {
    await page.goto("/reporting");
    const labels = await page.getByRole("navigation", { name: "Primary" }).getByRole("link").allTextContents();
    expect(labels.indexOf("Reporting")).toBe(labels.indexOf("Financials") - 1);
    await expect(page.getByRole("link", { name: "Reporting" })).toHaveAttribute("aria-current", "page");
  });

  test("Home: year-to-date revenue cards (synthetic here), month-to-date columns, Leases column with flags @mobile", async ({ page }, info) => {
    await page.goto("/");
    await expect(page.getByTestId("reporting-asof")).toContainText("as of Nov 1, 2026");
    await expect(page.getByTestId("reporting-synthetic")).toBeVisible();
    await expect(page.getByTestId("stc-ytd-revenue")).toContainText("STC YTD Revenue");
    await expect(page.getByTestId("stc-ytd-change")).toContainText(/Up|Down/);
    // Buff City Soap: synthetic BCS figures here; year to date has no 2025 on purpose, so the comparison reads pending.
    await expect(page.getByTestId("bcs-ytd-revenue")).toContainText("BCS YTD Revenue");
    await expect(page.getByTestId("bcs-ytd-revenue")).toContainText("All 7 stores");
    await expect(page.getByTestId("bcs-ytd-change")).toContainText("2025 comparison pending");
    for (const id of ["kpi-ebitda", "kpi-cogs", "kpi-labor", "kpi-revenue-real"]) await expect(page.getByTestId(id)).toHaveCount(0);
    const table = page.getByRole("table", { name: "Sun Tan City locations" });
    await expect(table.getByRole("columnheader", { name: "MTD SALES" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "LEASES" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "COGS" })).toHaveCount(0);
    await expect(page.getByTestId("lease-stc-0468").getByTestId("lease-flag")).toContainText("Expired");
    await expect(table.getByRole("row")).toHaveCount(16);
    const bcsTable = page.getByRole("table", { name: "Buff City Soap locations" });
    await expect(bcsTable.getByRole("columnheader", { name: "PTD SALES" })).toBeVisible();
    await expect(bcsTable.getByRole("row")).toHaveCount(8);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/reporting-home-${info.project.name}.png`, fullPage: true });
  });

  test("Financials: revenue cards, brand / store / year selectors, a store's comp reports @mobile", async ({ page }, info) => {
    await page.goto("/financials");
    await expect(page.getByRole("heading", { name: "Financials", level: 1 })).toBeVisible();
    await expect(page.getByTestId("stc-ytd-revenue")).toContainText("STC YTD Revenue");
    await expect(page.getByTestId("bcs-ytd-revenue")).toContainText("Year to date through Dec 12, 2026");
    await page.getByLabel("Store", { exact: true }).selectOption({ label: "0468 Lawrence" });
    await expect(page.getByRole("table", { name: "Year-to-date comp report: Lawrence" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Month-to-date comp report: Lawrence" })).toBeVisible();
    await page.getByLabel("Year", { exact: true }).selectOption("2024");
    await expect(page.getByTestId("ytd-2024-unavailable")).toBeVisible();
    await page.getByLabel("Brand", { exact: true }).selectOption("bcs");
    await page.getByLabel("BCS store", { exact: true }).selectOption("0066");
    await expect(page.getByRole("table", { name: "Year-to-date comp report: 0066 Kearney" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Period-to-date comp report: 0066 Kearney" })).toBeVisible();
    await expect(page.getByTestId("bcs-import")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/financials-${info.project.name}.png`, fullPage: true });
  });
});
