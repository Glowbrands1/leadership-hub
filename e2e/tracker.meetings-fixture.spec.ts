import { expect, test } from "@playwright/test";

// The Quarterly Tracker in synthetic fixture mode (no database), run by test:e2e:meetings. Only "Example measurable"
// rows with made-up numbers. One serial story: it saves and restores the in-memory tracker.
test.describe.configure({ mode: "serial" });

test("tracker: measurables with pace, rocks by quarter, an admin edit, history and restore", async ({ page }) => {
  await page.goto("/meetings");
  await page.getByRole("link", { name: "Open the Quarterly Tracker" }).click();
  await expect(page).toHaveURL(/\/meetings\/tracker$/);
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly Tracker" })).toBeVisible();
  const rowA = page.getByTestId("measurable-row").filter({ hasText: "Example measurable A" });
  await expect(rowA).toContainText("$820");
  await expect(rowA).toContainText("68%"); // 820 of 1,200
  await expect(rowA.getByText(/pace$/)).toBeVisible();

  await page.getByRole("tab", { name: "Rocks by quarter" }).click();
  await expect(page.getByTestId("rock-quarter").first()).toContainText("Q4 2026");

  // Edit: change a target and save.
  await page.getByRole("tab", { name: "Measurables" }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  const target = page.getByRole("region", { name: "Edit Example measurable A" }).getByLabel("Annual target");
  await target.fill("1640");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("tracker-status")).toHaveText("Saved.");
  await expect(rowA).toContainText("$1,640");
  await expect(rowA).toContainText("50%");

  // History: the earlier version is there; restoring it brings the old target back.
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tracker history" })).toBeVisible();
  await expect(page.getByTestId("tracker-version")).toHaveCount(2);
  await page.getByRole("link", { name: "View version 1" }).click();
  await expect(page.getByTestId("tracker-history-banner")).toContainText("You are looking at version 1");
  await expect(page.locator("main").getByRole("button", { name: "Edit" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore this version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
  await expect(page).toHaveURL(/\/meetings\/tracker$/);
  // The version page we came from stays mounted (hidden) after the client navigation: check the visible row.
  await expect(page.getByTestId("measurable-row").filter({ hasText: "Example measurable A", visible: true })).toContainText("$1,200");
});

test("tracker: a meetings-only person who is not in the Leadership meeting gets no numbers", async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  await context.addCookies([{ name: "fixture-viewer", value: "manager", url: baseURL! }]);
  const page = await context.newPage();
  await page.goto("/meetings");
  await expect(page.getByRole("link", { name: "Open the Quarterly Tracker" })).toHaveCount(0);
  await page.goto("/meetings/tracker");
  await expect(page.getByText("The tracker is limited to the Leadership team.")).toBeVisible();
  await expect(page.getByTestId("measurable-row")).toHaveCount(0);
  await context.close();
});

test("tracker: no sideways scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/meetings/tracker");
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly Tracker" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("tracker: the 3-year glide path is worked out from each measurable's baseline and long-term target", async ({ page }) => {
  await page.goto("/meetings/tracker");
  await page.getByRole("tab", { name: "3-Year Glide Path" }).click();
  const b = page.getByTestId("glide-row").filter({ hasText: "Example measurable B" });
  // 10 (2025) to 40 (2028): 20, 30, 40.
  await expect(b).toContainText("20");
  await expect(b).toContainText("30");
  await expect(b).toContainText("40");
  await expect(b.getByText(/^(On the path|Behind by .+)$/)).toBeVisible();
});

test("tracker: Team Health shows the latest pulse, its change and the pulse history", async ({ page }) => {
  await page.goto("/meetings/tracker");
  await page.getByRole("tab", { name: "Team Health" }).click();
  await expect(page.getByRole("heading", { name: "Pulse 2026-10-15" })).toBeVisible();
  await expect(page.getByTestId("health-overall")).toContainText("%");
  await expect(page.getByTestId("behavior-row").first()).toContainText("Example behavior one");
  await expect(page.getByTestId("pulse-row")).toHaveCount(2);
});

test("tracker: the measurables table fits a 1360px screen (no sideways scroll, pace visible) and shows a scroll cue on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/meetings/tracker");
  const table = page.getByRole("table", { name: "Quarterly measurables" });
  await expect(table).toBeVisible();
  const scroller = page.getByRole("region", { name: "Quarterly measurables, scrollable" });
  expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("scroll-cue")).toHaveCount(0);
  // Every pace chip is fully inside the card.
  const card = (await scroller.boundingBox())!;
  for (const chip of await table.getByText(/pace$/).all()) {
    const b = (await chip.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(card.x + card.width);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("scroll-cue")).toBeVisible();
  // Scrolled to the end, the cue goes away.
  await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(page.getByTestId("scroll-cue")).toHaveCount(0);
});
