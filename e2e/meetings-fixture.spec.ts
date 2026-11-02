import { expect, test } from "@playwright/test";

// L10 meetings in synthetic fixture mode (no database): npm run build && npm run test:e2e:meetings
// One serial story, because the fixture store lives in the server's memory and this test changes it.
test.describe.configure({ mode: "serial" });

test("leaving a running meeting asks first; ending it from the prompt saves the recap", async ({ page }) => {
  await page.goto("/meetings/leadership");
  await page.getByRole("button", { name: "Start meeting" }).click();
  await expect(page.getByTestId("clock")).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");

  // An in-app link is held, the dialog takes focus, and Escape stays on the meeting.
  await page.getByRole("link", { name: "← All meetings" }).click();
  const dialog = page.getByRole("dialog", { name: "End the meeting before you leave?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Stay" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/meetings\/leadership$/);

  // Closing the tab asks too (the browser's own prompt).
  let unloadPrompt = false;
  page.once("dialog", async (d) => {
    unloadPrompt = d.type() === "beforeunload";
    await d.dismiss();
  });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => unloadPrompt).toBe(true);
});

test("End meeting & save recap from the prompt, then the recaps list has it", async ({ page }) => {
  await page.goto("/meetings/leadership");
  // Still running from the first test (the same server).
  await expect(page.getByTestId("clock")).toBeVisible();
  await page.getByRole("link", { name: "← All meetings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End meeting & save recap" }).click();
  await expect(page).toHaveURL(/\/meetings$/);
  await page.goto("/meetings/recaps");
  await expect(page.getByRole("region", { name: /Leadership L10 recap/ }).first()).toBeVisible();
  // Ended on purpose: not marked as auto-saved.
  await expect(page.getByTestId("recap-auto-saved")).toHaveCount(0);
});

test("per-person ranking: two people rank, everyone sees who ranked what; the old shared rank is kept until then", async ({ browser, baseURL }) => {
  const as = async (who: string) => {
    const context = await browser.newContext();
    await context.addCookies([{ name: "fixture-viewer", value: who, url: baseURL! }]);
    const page = await context.newPage();
    await page.goto("/meetings/leadership");
    // The earlier test ended this meeting: reopen it (no clock is started) to get the agenda back.
    // Wait until the page shows one or the other first, so the check is not made before it has loaded.
    const reopen = page.getByRole("button", { name: "Reopen this meeting" });
    await expect(page.getByRole("region", { name: "Agenda" }).or(reopen)).toBeVisible();
    if (await reopen.isVisible()) {
      await reopen.click();
      await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
    }
    await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
    return { page, context };
  };
  const curt = await as("Curt");
  const overview = (p: typeof curt.page) => p.getByRole("region", { name: "Ranking overview" });
  // Nobody has voted: the old shared rank 1 still shows.
  await expect(overview(curt.page).getByTestId("rank-previous")).toContainText("1 Sample open issue two");
  await curt.page.getByRole("button", { name: "Rank by you: none: Sample open issue one" }).click();
  await expect(curt.page.getByRole("button", { name: "Rank by you: 1: Sample open issue one" })).toHaveAttribute("aria-pressed", "true");
  await expect(curt.page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");

  const marissa = await as("Marissa");
  await expect(overview(marissa.page).getByTestId("rank-row").first()).toContainText("#1 · 1 (Curt)");
  // Marissa's own control is empty: Curt's vote is not hers.
  await marissa.page.getByRole("button", { name: "Rank by you: none: Sample open issue one" }).click();
  await expect(overview(marissa.page).getByTestId("rank-row").first()).toContainText("#1 · 2 (Curt, Marissa)");
  await expect(overview(marissa.page).getByTestId("rank-row").first()).toContainText("2 votes");
  await expect(overview(marissa.page).getByTestId("rank-voters")).toContainText("Voted: Curt, Marissa");
  await expect(marissa.page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");

  // Curt reloads: both votes are there, his own pick is still his.
  await curt.page.reload();
  await curt.page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
  await expect(overview(curt.page).getByTestId("rank-row").first()).toContainText("#1 · 2 (Curt, Marissa)");
  await expect(curt.page.getByRole("button", { name: "Rank by you: 1: Sample open issue one" })).toBeVisible();
  // Clicking his rank again clears only his vote.
  await curt.page.getByRole("button", { name: "Rank by you: 1: Sample open issue one" }).click();
  await expect(overview(curt.page).getByTestId("rank-row").first()).toContainText("#1 · 1 (Marissa)");
  await curt.context.close();
  await marissa.context.close();
});

test("quarterly report: every section in order, placeholders for what the Hub does not track, and a landscape PDF with one section per page", async ({ page }) => {
  await page.goto("/meetings/leadership");
  await page.getByRole("link", { name: "Quarterly report" }).click();
  await expect(page).toHaveURL(/\/meetings\/report$/);
  await expect(page.getByRole("heading", { level: 1, name: "Quarterly report" })).toBeVisible();
  // Scoped to the report: the meeting page we came from stays mounted (hidden) after a client navigation.
  await expect(page.locator(".report section h2")).toHaveText([
    "Quarterly Report",
    "Goals",
    "Business Plan",
    "Organizational Chart",
    "Issues",
    "Metrics",
    "Team Health",
    "Quarterly Tracker",
    "3-Year Glide Path",
    "Annual Goals & Measurables",
    "Marketing by Brand",
  ]);
  await expect(page.getByTestId("report-placeholder")).toHaveCount(5);
  await expect(page.getByRole("table", { name: /^Scorecard: / }).first()).toBeVisible();
  await expect(page.getByTestId("issues-note")).toContainText("Open on the IDS list as of");

  // Print: one section per page, nothing wider than the page, landscape pages.
  await page.emulateMedia({ media: "print" });
  const breaks = await page.locator(".report-sheet").evaluateAll((els) => els.map((e) => getComputedStyle(e).breakBefore));
  expect(breaks[0]).toBe("avoid");
  expect(breaks.slice(1).every((b) => b === "page")).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await page.locator(".print\\:hidden").first().isVisible()).toBe(false);
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  const pages = pdf.match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;
  expect(pages).toBeGreaterThanOrEqual(11);
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(pdf);
  expect(Number(box?.[1])).toBeGreaterThan(Number(box?.[2]));

  // A phone screen: no sideways scrolling.
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("no hydration errors on the meeting page (with the clock running) and on recaps", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e).slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && /hydrat|#418|#423|#425/i.test(m.text()) && problems.push(m.text().slice(0, 200)));
  await page.goto("/meetings/leadership");
  // A running clock is what used to differ between the server and the browser.
  // Wait for the page to show one of its states first, so the checks are not made before it has loaded.
  const reopen = page.getByRole("button", { name: "Reopen this meeting" });
  const start = page.getByRole("button", { name: "Start meeting" });
  await expect(reopen.or(start).or(page.getByTestId("clock"))).toBeVisible();
  if (await reopen.isVisible()) {
    await reopen.click();
    await expect(start).toBeVisible();
  }
  if (await start.isVisible()) await start.click();
  await expect(page.getByTestId("clock")).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
  // Several loads, so a second boundary falls between server render and hydration at least once.
  for (let i = 0; i < 4; i++) {
    await page.reload();
    await expect(page.getByTestId("clock")).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await page.goto("/meetings/recaps");
  await expect(page.getByRole("heading", { level: 1, name: "Meeting recaps" })).toBeVisible();
  await page.reload();
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
});
