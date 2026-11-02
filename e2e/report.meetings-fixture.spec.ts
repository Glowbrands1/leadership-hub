import { expect, test } from "@playwright/test";

// The per-meeting report and the recaps export, in synthetic fixture mode (no database), run by test:e2e:meetings.
// Read-only: these use the seeded sample data, so they do not depend on the order of the other meetings tests.

test("meeting report: Export PDF opens that meeting's own report, every section in order, landscape PDF with one section per page", async ({ page }) => {
  // The meeting's Export PDF opens its report. (Followed by URL, not a click: another test may have this meeting
  // running, and leaving a running meeting asks first.)
  await page.goto("/meetings/leadership");
  await expect(page.getByRole("link", { name: "Export PDF" })).toHaveAttribute("href", "/meetings/leadership/report");
  await page.goto("/meetings/leadership/report");
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly report" })).toBeVisible();
  // Scoped to the report (after a client navigation the previous page stays mounted, hidden).
  await expect(page.locator(".report section h2")).toHaveText([
    "Quarterly Report",
    "Goals",
    "Business Plan",
    "Organizational Chart",
    "Issues",
    "Metrics",
    "Meeting Recaps",
    "Team Health",
    "Quarterly Tracker",
    "3-Year Glide Path",
    "Annual Goals & Measurables",
    "Marketing by Brand",
  ]);
  await expect(page.locator(".report").getByText("JB & Associates, Leadership L10 ·").first()).toBeVisible();
  // The company pages come from the Quarterly Tracker (synthetic fixture data); only Marketing by Brand is not tracked.
  // (The 3-year glide path page is filled from the new tracker shape in a later update; until then a placeholder.)
  await expect(page.getByTestId("report-placeholder")).toHaveCount(2);
  await expect(page.locator("#marketing-by-brand").getByTestId("report-placeholder")).toBeVisible();
  await expect(page.locator("#three-year-glide").getByTestId("report-placeholder")).toBeVisible();
  await expect(page.getByTestId("report-quarterly-tracker")).toContainText("Example measurable A");
  await expect(page.getByTestId("report-team-health")).toContainText("Pulse 2026-10-15");
  await expect(page.getByTestId("report-annual-goals")).toContainText("Example measurable B");
  await expect(page.getByRole("table", { name: /^Scorecard: / }).first()).toBeVisible();
  await expect(page.getByTestId("issues-note")).toContainText("Open on the IDS list as of");
  // Only Leadership recaps (the fixture seeds one).
  await expect(page.getByRole("table", { name: "Leadership L10 recaps" })).toBeVisible();

  // Print: one section per page, nothing wider than the page, landscape pages.
  await page.emulateMedia({ media: "print" });
  const breaks = await page.locator(".report-sheet").evaluateAll((els) => els.map((e) => getComputedStyle(e).breakBefore));
  expect(breaks[0]).toBe("avoid");
  expect(breaks.slice(1).every((b) => b === "page")).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await page.locator(".print\\:hidden").first().isVisible()).toBe(false);
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  const pages = pdf.match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  expect(pages).toBeGreaterThanOrEqual(12);
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(pdf);
  expect(Number(box?.[1])).toBeGreaterThan(Number(box?.[2]));

  // A phone screen: no sideways scrolling.
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("each meeting has its own report, only for people who can open that meeting; recaps export one meeting at a time", async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  // The synthetic "manager" viewer is in the STC DM meeting only.
  await context.addCookies([{ name: "fixture-viewer", value: "manager", url: baseURL! }]);
  const page = await context.newPage();
  await page.goto("/meetings/stc-dm/report");
  await expect(page.locator(".report section h2")).toHaveText(["Quarterly Report", "Goals", "Business Plan", "Organizational Chart", "Issues", "Metrics", "Meeting Recaps"]);
  await expect(page.locator(".report").getByText("JB & Associates, STC DM L10 ·").first()).toBeVisible();
  // The company pages are the Leadership report's only.
  await expect(page.getByTestId("report-placeholder")).toHaveCount(0);
  // A meeting this person cannot open is not found, like the meeting page itself (the status is already sent by the
  // prerendered shell, so check what is shown): no report, none of its data.
  await page.goto("/meetings/leadership/report");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  await expect(page.locator(".report")).toHaveCount(0);

  // Recaps: no Export PDF until a meeting is picked; then it prints that meeting's recaps only.
  await page.goto("/meetings/recaps");
  await expect(page.getByRole("button", { name: /^Export PDF/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Recaps by meeting" }).getByRole("link")).toHaveText(["All meetings", "STC DM L10"]);
  await page.getByRole("navigation", { name: "Recaps by meeting" }).getByRole("link", { name: "STC DM L10" }).click();
  await expect(page).toHaveURL(/\?meeting=stc-dm$/);
  await expect(page.getByRole("button", { name: "Export PDF: STC DM L10 recaps" })).toBeVisible();
  // Asking for a meeting this person cannot open shows only what they may see, with no export.
  await page.goto("/meetings/recaps?meeting=leadership");
  await expect(page.getByRole("button", { name: /^Export PDF/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /Leadership L10 recap/ })).toHaveCount(0);
  await context.close();
});

test("recaps filtered to one meeting show only that meeting's recaps", async ({ page }) => {
  await page.goto("/meetings/recaps?meeting=leadership");
  await expect(page.getByRole("button", { name: "Export PDF: Leadership L10 recaps" })).toBeVisible();
  const regions = page.getByRole("region", { name: / recap / });
  await expect(regions.first()).toBeVisible();
  for (const name of await regions.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))) expect(name).toMatch(/^Leadership L10 recap /);
});

test("the old Leadership-only report address still works: it opens the Leadership report", async ({ page }) => {
  await page.goto("/meetings/report");
  await expect(page).toHaveURL(/\/meetings\/leadership\/report$/);
  await expect(page.locator(".report").getByText("JB & Associates, Leadership L10 ·").first()).toBeVisible();
});
