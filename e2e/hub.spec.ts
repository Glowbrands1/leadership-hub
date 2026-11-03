import { expect, test, type Page } from "@playwright/test";

const SECTIONS = [
  { nav: "Home", path: "/", heading: "Leadership overview" },
  { nav: "Meetings", path: "/meetings", heading: "Meetings" },
  { nav: "Business Plan", path: "/business-plan", heading: /Business Plan/ },
  { nav: "Tracker", path: "/meetings/tracker", heading: "Quarterly Tracker" },
  { nav: "Org Chart", path: "/org-chart", heading: "Accountability chart" },
  { nav: "Salon Details", path: "/salon", heading: "Omaha West" },
  { nav: "Leases", path: "/leases", heading: "Lease portfolio" },
  { nav: "Financials", path: "/financials", heading: "Financials" },
];

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

test("sidebar navigates to every section without errors", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  for (const s of SECTIONS) {
    await nav.getByRole("link", { name: s.nav, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${s.path === "/" ? "/$" : s.path}`));
    await expect(page.getByRole("heading", { level: 1, name: s.heading })).toBeVisible();
    await expect(nav.getByRole("link", { name: s.nav, exact: true })).toHaveAttribute("aria-current", "page");
  }
  expect(errors).toEqual([]);
});

test("home lists every location with HVAC and floorplan links into Salon Details", async ({ page }) => {
  // Home now lists the real locations of both companies. Opening one is covered by the Salon Details suites
  // (e2e/salon-details*.spec.ts); the default build has no salon data, so here we check the links Home offers.
  await page.goto("/");
  const row = page.getByRole("row", { name: /Kansas City Wornall/ });
  await expect(row).toBeVisible();
  await expect(row.getByRole("link", { name: "HVAC records for Kansas City Wornall" })).toHaveAttribute("href", /^\/salon\/details\?salon=MO-WOR&tab=hvac$/);
  await expect(row.getByRole("link", { name: "Floorplan for Kansas City Wornall" })).toHaveAttribute("href", /^\/salon\/details\?salon=MO-WOR&tab=plan$/);
  expect(await page.getByRole("row").count()).toBeGreaterThan(20);
});

test("the old L10 Meeting page now leads to Meetings (the sidebar tab was removed)", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link", { name: "L10 Meeting" })).toHaveCount(0);
  await page.goto("/l10");
  await expect(page).toHaveURL(/\/meetings$/);
  await expect(page.getByRole("heading", { level: 1, name: "Meetings" })).toBeVisible();
});

test("the sidebar has no Ask buttons; Switch app is the last control and lists the other apps", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Ask Sunny", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ask Bubbles", exact: true })).toHaveCount(0);
  const trigger = page.getByRole("button", { name: /Switch app/ });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const menu = page.getByRole("menu", { name: "Switch app" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Ask Sunny/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Ask Bubbles/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("leases row selection drives key terms and documents", async ({ page }) => {
  await page.goto("/leases");
  await page.getByRole("row", { name: /Lincoln South/ }).click();
  await expect(page.getByRole("heading", { name: "Key terms · Lincoln South" })).toBeVisible();
  await page.getByRole("button", { name: "Renewal notice template.pdf" }).click();
  await expect(page.getByRole("dialog", { name: "Renewal notice template.pdf" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// CHANGED with the Home/Financials build: the mock P&L, KPI cards, trend and COGS blocks are gone. Real figures need reporting access, which
// this default run has not got, so the page says so plainly (the figures themselves are checked in reporting.spec.ts with fixture data).
test("financials shows a plain message without reporting access", async ({ page }) => {
  await page.goto("/financials");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Financials");
  await expect(page.getByTestId("financials-unavailable")).toContainText("available to Leadership Hub administrators");
  await expect(page.getByTestId("revenue-cards")).toHaveCount(0);
});

test("home has no revenue cards without reporting access, and a Leases column", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("revenue-cards")).toHaveCount(0);
  const table = page.getByRole("table", { name: "Locations" });
  await expect(table.getByRole("columnheader", { name: "LEASES" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "COGS" })).toHaveCount(0);
  await expect(table.getByRole("link", { name: "Lease for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=lease");
});

test("pages fit a phone screen without horizontal scroll @mobile", async ({ page }) => {
  for (const s of SECTIONS) {
    await page.goto(s.path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${s.path} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
  }
});
