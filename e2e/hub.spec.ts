import { expect, test, type Page } from "@playwright/test";

const SECTIONS = [
  { nav: "Home", path: "/", heading: "Leadership overview" },
  { nav: "L10 Meeting", path: "/l10", heading: /Leadership L10/ },
  { nav: "Business Plan", path: "/business-plan", heading: /Business Plan/ },
  { nav: "Org Chart", path: "/org-chart", heading: "Accountability chart" },
  { nav: "Salon Details", path: "/salon", heading: "Omaha West" },
  { nav: "Leases", path: "/leases", heading: "Lease portfolio" },
  { nav: "Financials", path: "/financials", heading: /Executive financials/ },
];

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

test("sidebar navigates to all seven sections without errors", async ({ page }) => {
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

test("home floorplan link opens that salon and HVAC records update status", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("row", { name: /Overland Park/ }).getByRole("link", { name: "View" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overland Park" })).toBeVisible();

  await page.getByRole("tab", { name: "HVAC" }).click();
  await expect(page).toHaveURL(/tab=hvac/);
  const log = page.getByRole("region", { name: "HVAC service log" });
  await expect(log.getByText("Overdue")).toBeVisible();

  await page.getByRole("region", { name: "HVAC service log" }).getByRole("button", { name: "Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add HVAC service record" });
  await dialog.getByLabel("Unit").selectOption({ label: "RTU 3" });
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(log.getByText("Overdue")).toHaveCount(0);

  // Home reflects the new worst status (RTU 2 is still due soon).
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("row", { name: /Overland Park/ }).getByText("Due soon")).toBeVisible();
});

test("L10 edits persist across reloads and meeting timer runs", async ({ page }) => {
  await page.goto("/l10");
  const todo = page.getByLabel(/Send Q4 promo calendar/);
  await todo.check();
  await page.reload();
  await expect(page.getByLabel(/Send Q4 promo calendar/)).toBeChecked();

  await page.getByRole("button", { name: "Start meeting" }).click();
  await expect(page.getByTestId("meeting-timer")).toHaveText(/0:0[1-9]/, { timeout: 5000 });
  await page.getByRole("button", { name: "End meeting" }).click();
  await page.getByRole("button", { name: "Save and end" }).click();
  await expect(page.getByRole("button", { name: "Start meeting" })).toBeVisible();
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

test("financial filters change the P&L", async ({ page }) => {
  await page.goto("/financials");
  const revenue = page.getByTestId("fin-revenue");
  const mtd = await revenue.textContent();
  await page.getByLabel("Period").selectOption("ytd");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/YTD 2026/);
  await expect(revenue).not.toHaveText(mtd!);
  await page.getByLabel("Region").selectOption("NE");
  await expect(page.getByRole("region", { name: "COGS targets" }).getByText("Kansas City Plaza")).toHaveCount(0);
});

test("pages fit a phone screen without horizontal scroll @mobile", async ({ page }) => {
  for (const s of SECTIONS) {
    await page.goto(s.path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${s.path} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
  }
});
