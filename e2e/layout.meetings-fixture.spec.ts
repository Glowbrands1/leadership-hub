import { expect, test, type Locator } from "@playwright/test";
import { MEETING_KEYS, idsRanking } from "../src/lib/meetings/config";

// Layout checks in synthetic fixture mode, run by test:e2e:meetings. Read-only: the STC DM meeting is not used by
// the meetings story, and the report only reads.

const box = async (l: Locator) => (await l.boundingBox())!;
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of [390, 360]) {
  test(`IDS add-issue row: the field, Add issue and search do not overlap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/meetings/stc-dm");
    await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /· IDS/ }).click(); // "IDS" in the STC DM L10's Bloom agenda since 15 Nov 2026
    const field = page.getByRole("textbox", { name: "Identify a new issue" }).or(page.getByRole("combobox", { name: "Identify a new issue" }));
    const add = page.getByRole("button", { name: "Add issue" });
    const search = page.getByRole("searchbox", { name: "Search issues" });
    const [f, a, s] = [await box(field), await box(add), await box(search)];
    expect(overlap(f, a)).toBe(false);
    expect(overlap(f, s)).toBe(false);
    expect(overlap(a, s)).toBe(false);
    // Everything stays on screen, and the controls keep their 44px height.
    for (const b of [f, a, s]) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("IDS add-issue row: one line on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/meetings/stc-dm");
  await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /· IDS/ }).click(); // "IDS" in the STC DM L10's Bloom agenda since 15 Nov 2026
  const field = page.getByRole("textbox", { name: "Identify a new issue" }).or(page.getByRole("combobox", { name: "Identify a new issue" }));
  const [f, s] = [await box(field), await box(page.getByRole("searchbox", { name: "Search issues" }))];
  expect(Math.abs(f.y - s.y)).toBeLessThan(4);
});

test("printed report: every Metrics page after the first repeats the section header", async ({ page }) => {
  await page.goto("/meetings/leadership/report");
  const tables = page.locator(".report-metrics");
  await expect(tables.first()).toBeVisible();
  const owners = await tables.count();
  expect(owners).toBeGreaterThan(1);
  // On screen the repeat is hidden; in print each later owner's page starts with it.
  await expect(page.getByTestId("report-continued").first()).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("report-continued")).toHaveCount(owners - 1);
  for (const band of await page.getByTestId("report-continued").all()) {
    await expect(band).toBeVisible();
    await expect(band).toContainText("Metrics (continued)");
    await expect(band).toContainText("JB & Associates, Leadership L10 ·");
  }
});

// A meeting that ranks IDS, taken from config.ts (idsRanking) rather than written in. This test opened bcs-gm until
// 15 Nov 2026, but the BCS GM L10 has worked IDS without ranking since 14 Nov 2026 (IDS_WITHOUT_RANKING), so it had no
// Rank button and the test could only fail. Leadership is left out: the meetings story writes to it.
const RANKED = MEETING_KEYS.find((k) => k !== "leadership" && idsRanking(k))!;

test("IDS rows: no number circle beside Rank (the priority tag is in the title); every row's Rank button lines up, also at 390 and 360", async ({ page }) => {
  await page.goto(`/meetings/${RANKED}`);
  await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
  const field = page.getByRole("textbox", { name: "Identify a new issue" }).or(page.getByRole("combobox", { name: "Identify a new issue" }));
  for (const t of ["Example issue one", "Example issue two", "Example issue three"]) {
    await field.fill(t);
    await page.getByRole("button", { name: "Add issue" }).click();
  }
  await page.getByRole("button", { name: "Rank by you: none: Example issue two" }).click();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
  const list = page.getByRole("list", { name: "Open issues" });
  // The ranked issue is first (the room's order), tagged in its title; nothing is drawn beside Rank.
  await expect(list.getByRole("listitem").first()).toContainText("Example issue two");
  await expect(list.getByTestId("room-rank").first()).toHaveText("Priority 1");
  await expect(list.getByLabel(/Room's rank/)).toHaveCount(0);
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    const xs = await list.getByRole("button", { name: /^Rank by you/ }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
    expect(xs).toHaveLength(3);
    expect(new Set(xs).size).toBe(1);
    // Titles line up too (the Rank control has one width whether it says "Rank" or "You: 1").
    const titles = await list.getByRole("listitem").evaluateAll((lis) => lis.map((li) => Math.round(li.querySelectorAll("button")[1].getBoundingClientRect().x)));
    expect(new Set(titles).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("org chart page: the Leadership Team diagram from the Leadership L10 above the company tree; its edit link opens the Accountability Chart", async ({ page }) => {
  await page.goto("/meetings/org-chart");
  const team = page.getByTestId("leadership-team");
  await expect(team).toBeVisible();
  await expect(team.getByTestId("leadership-seat")).toHaveCount(3);
  await expect(team).toContainText("Example Visionary");
  await expect(team).toContainText("Open");
  // The company tree is still on the page, below it.
  await expect(page.getByText(/43 seats · 25 open/)).toBeVisible();
  const teamBox = (await team.boundingBox())!;
  const treeBox = (await page.getByText(/43 seats · 25 open/).boundingBox())!;
  expect(teamBox.y).toBeLessThan(treeBox.y);
  // Phone: no sideways scroll.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await team.getByRole("link", { name: "Edit in the Leadership Accountability Chart" }).click();
  await expect(page).toHaveURL(/\/meetings\/leadership\?view=accountability$/);
  await expect(page.getByRole("heading", { level: 2, name: "Accountability Chart" })).toBeVisible();
});

test("notification bell: dark ink on the light sidebar, light on the dark meeting bar, unread count in red", async ({ page }) => {
  await page.goto("/meetings/tracker");
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  await expect(page.getByTestId("bell-count").first()).toBeVisible();
  expect(await bell.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(10, 10, 10)");
  expect(await page.getByTestId("bell-count").first().evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(["rgb(209, 26, 42)", "rgb(255, 255, 255)"]);
  await page.goto("/meetings/leadership");
  await expect(page.getByTestId("bell-count").first()).toBeVisible();
  expect(await page.getByRole("button", { name: /^Notifications/ }).first().evaluate((el) => getComputedStyle(el).color)).toBe("rgb(232, 228, 216)");
});

test("notification bell rings while anything is unread and stops after Mark all read; still for reduced motion", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  // A viewer of their own, so marking everything read does not affect other tests.
  await ctx.addCookies([{ name: "fixture-viewer", value: "BellTester", url: baseURL! }]);
  const page = await ctx.newPage();
  await page.goto("/meetings/tracker");
  const icon = page.getByTestId("bell-icon").first();
  await expect(icon).toHaveAttribute("data-ringing", "true");
  expect(await icon.evaluate((el) => getComputedStyle(el).animationName)).toBe("bell-ring");
  await page.goto("/notifications");
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(icon).toHaveAttribute("data-ringing", "false");
  expect(await icon.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await ctx.close();

  const still = await browser.newContext({ reducedMotion: "reduce" });
  await still.addCookies([{ name: "fixture-viewer", value: "BellStill", url: baseURL! }]);
  const p2 = await still.newPage();
  await p2.goto("/meetings/tracker");
  await expect(p2.getByTestId("bell-icon").first()).toHaveAttribute("data-ringing", "true");
  expect(await p2.getByTestId("bell-icon").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await still.close();
});
