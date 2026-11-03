import { expect, test } from "@playwright/test";

// The Quarterly Tracker in synthetic fixture mode (no database), run by test:e2e:meetings. Only "Example …" rows.
// One serial story: it saves, imports and restores the in-memory tracker.
test.describe.configure({ mode: "serial" });

const EXPORT = {
  settings: { currentQuarter: "2026-Q4", year: 2026 },
  quarters: [{ id: "2026-Q4", label: "Q4 2026", meetingDate: "2027-01-05", notes: "", order: 1, period: "Oct–Dec", year: 2026 }],
  rocks: [
    { id: "x1", company: true, owner: "", quarter: "2026-Q4", status: "on", title: "Example imported company rock", notes: "", order: 1 },
    { id: "x2", company: false, owner: "Alex Example", quarter: "2026-Q4", status: "done", title: "Example imported rock", notes: "", order: 2 },
  ],
  goals: [],
  years: [{ year: 2026, futureDate: "", revenue: "", notes: "", measurables: [{ label: "Example imported measurable", baseline: "1", target: "4", q: { "1": "2", "2": "", "3": "", "4": "" } }] }],
  teamhealth: [],
  issues: [],
  plan: { threeyear: { measurables: [], looksLike: [] }, reference: {}, core: { vision: "Example vision" } },
};

test("Leadership report: the company pages are filled from the tracker and the Business Plan", async ({ page }) => {
  // First in this serial file, so the tracker is still the fixture's.
  await page.goto("/meetings/leadership/report");
  // The company pages come from the Quarterly Tracker and the Business Plan (synthetic fixture data): all filled.
  await expect(page.getByTestId("report-placeholder")).toHaveCount(0);
  // Goals from the tracker's current quarter.
  await expect(page.getByTestId("rocks-done")).toHaveText("Quarterly Rocks, Q3 2026: 1 of 3 done (33%)");
  await expect(page.getByTestId("report-trend-tile")).toHaveCount(2);
  await expect(page.getByTestId("report-quarterly-tracker")).toContainText("Example rock one");
  await expect(page.getByTestId("report-annual-goals")).toContainText("Example measurable A");
  await expect(page.getByTestId("report-annual-goals")).toContainText("Example annual goal one");
  await expect(page.getByTestId("report-glide")).toContainText("ahead by 1");
  await expect(page.getByTestId("report-glide")).toContainText("In motion");
  await expect(page.getByTestId("report-health-overall")).toHaveText("68%");
  await expect(page.getByTestId("report-long-term-issues")).toContainText("Example long-term issue");
  await expect(page.getByTestId("report-people")).toContainText("Pat Example");
  await expect(page.getByTestId("report-marketing")).toContainText("Sample people we serve");
});

test("tracker: overview, rocks and annual goals; an admin edits and saves; import replaces it; restore brings it back", async ({ page }) => {
  await page.goto("/meetings");
  await page.getByRole("link", { name: "Open the Quarterly Tracker" }).click();
  await expect(page).toHaveURL(/\/meetings\/tracker$/);
  await expect(page.getByTestId("overview-quarter")).toHaveText("Q3 2026");
  await expect(page.getByTestId("overview-rock-score")).toHaveText("1/3 (33%)");
  await expect(page.getByTestId("overview-measurable").first()).toContainText("$0.82M YTD Q3");

  await page.getByRole("tab", { name: "Rocks" }).click();
  await expect(page.getByTestId("rock-group").first()).toContainText("Company Rocks");
  await page.getByRole("tab", { name: "Annual goals" }).click();
  await expect(page.getByTestId("year-measurable").first()).toContainText("68%");
  await expect(page.getByTestId("goal").first()).toContainText("Example annual goal one");

  // Edit: mark a rock done, save.
  await page.getByRole("tab", { name: "Rocks" }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("combobox", { name: "Status of Example rock two" }).selectOption("done");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("tracker-status")).toHaveText("Saved.");
  await expect(page.getByTestId("rock-score")).toHaveText("Score 2/3 (67%)");

  // Import: the export replaces everything in one save.
  await page.getByRole("button", { name: "Import from Quarterly Tracker export" }).click();
  await page.getByLabel("The export file (.json)").setInputFiles({ name: "export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(EXPORT)) });
  await expect(page.getByTestId("import-preview")).toContainText("Rocks");
  await page.getByRole("button", { name: "Replace the tracker with this file" }).click();
  // The file's business-plan part is offered as a separate step; skipped here (the Leadership document is shared
  // with the meetings tests running beside this one).
  await expect(page.getByTestId("core-step")).toContainText("Vision");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByTestId("tracker-status")).toContainText("Imported");
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByTestId("overview-quarter")).toHaveText("Q4 2026");
  await expect(page.getByTestId("overview-rock-score")).toHaveText("1/2 (50%)");

  // History has the saved and imported versions; restoring the edited one brings the rocks back.
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByTestId("tracker-version")).toHaveCount(3);
  await page.getByRole("link", { name: "View version 2" }).click();
  await page.getByRole("button", { name: "Restore this version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
  await expect(page).toHaveURL(/\/meetings\/tracker$/);
  await page.reload();
  await page.getByRole("combobox", { name: "Quarter" }).selectOption("2026-Q3");
  await expect(page.getByTestId("overview-rock-score")).toHaveText("2/3 (67%)");
});

test("tracker: a meetings-only person who is not in the Leadership meeting gets no numbers", async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  await context.addCookies([{ name: "fixture-viewer", value: "manager", url: baseURL! }]);
  const page = await context.newPage();
  await page.goto("/meetings");
  await expect(page.getByRole("link", { name: "Open the Quarterly Tracker" })).toHaveCount(0);
  await page.goto("/meetings/tracker");
  await expect(page.getByText("The tracker is limited to the Leadership team.")).toBeVisible();
  await expect(page.getByTestId("overview-quarter")).toHaveCount(0);
  await context.close();
});

test("tracker: every tab fits a phone (no sideways page scroll), and the measurables table shows a scroll cue there", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/meetings/tracker");
  for (const tab of ["Overview", "Rocks", "Annual goals", "3-year plan", "Long-term issues", "Reference", "Team health"]) {
    await page.getByRole("tab", { name: tab }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.getByRole("tab", { name: "Annual goals" }).click();
  await page.getByRole("combobox", { name: "Year" }).selectOption("2026");
  await expect(page.getByTestId("scroll-cue")).toBeVisible();
});

test("tracker: the 3-year plan's glide path and what it looks like; long-term issues", async ({ page }) => {
  // Read-only checks on the fixture (the serial story above restores the edited version, whose plan is the fixture's).
  await page.goto("/meetings/tracker");
  await page.getByRole("tab", { name: "3-year plan" }).click();
  await expect(page.getByTestId("three-year-statement")).toHaveText("$3M by Dec 31, 2028");
  await expect(page.getByTestId("glide-row")).toContainText("ahead by 1");
  await expect(page.getByTestId("looks-like")).toContainText("In motion");
  await page.getByRole("tab", { name: "Long-term issues" }).click();
  await expect(page.getByTestId("issue-open")).toContainText("Example long-term issue");
});

test("tracker: Reference shows the Business Plan's vision, values and brands, and the tracker's flywheels, S.W.O.T.T. and key people", async ({ page }) => {
  await page.goto("/meetings/tracker");
  await page.getByRole("tab", { name: "Reference" }).click();
  await expect(page.getByRole("region", { name: "Vision" })).toContainText("Sample vision");
  await expect(page.getByTestId("core-value")).toContainText("Sample value");
  await expect(page.getByTestId("brand")).toContainText("Sample people we serve");
  await expect(page.getByTestId("flywheel")).toContainText("Attract");
  await expect(page.getByTestId("swott").first()).toContainText("Example strength");
  await expect(page.getByTestId("person")).toHaveCount(3);
  // The team assessment scatter and the nine-box: one dot per person with both values; two people share a point.
  await expect(page.getByTestId("assessment-dot")).toHaveCount(3);
  await expect(page.getByTestId("potential-dot")).toHaveCount(3);
  await expect(page.getByTestId("nine-box-cell")).toHaveCount(9);
  await expect(page.getByTestId("flywheel-donut")).toBeVisible();
  await expect(page.getByTestId("flywheel-stage")).toHaveCount(2);
  await expect(page.getByTestId("trend-chip")).toHaveText(["Example trend"]);
});

test("Business Plan page: Vision, Mission (purpose) and the brand cards are editable there", async ({ page }) => {
  await page.goto("/business-plan");
  await expect(page.getByLabel("Vision")).toHaveValue("Sample vision");
  await expect(page.getByLabel("Mission (purpose)")).toHaveValue("Sample purpose");
  await expect(page.getByTestId("brand-card")).toHaveCount(1);
  await expect(page.getByLabel("Why us 1 for Sample Brand")).toHaveValue("Sample reason one");
});

test("tracker: Team health shows each pulse's competencies, behaviours, where to focus and the trend", async ({ page }) => {
  await page.goto("/meetings/tracker");
  await page.getByRole("tab", { name: "Team health" }).click();
  await expect(page.getByRole("region", { name: "Trust" })).toContainText("admitting mistakes");
  await expect(page.getByTestId("pulse-overall")).toHaveText(/68%/);
  await expect(page.getByTestId("behavior")).toHaveCount(2);
  await expect(page.getByTestId("focus").first()).toContainText("Example behavior one");
  await expect(page.getByTestId("trend-row")).toHaveCount(2);
  await page.getByRole("combobox", { name: "Pulse" }).selectOption({ label: "7/15/26" });
  await expect(page.getByTestId("pulse-overall")).toHaveText(/66%/);
});
