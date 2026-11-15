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

// Changed on purpose (15 Nov 2026): the Leadership L10 numbers this meeting's 1, 2 and 3 on the list (the owner's
// request) instead of per-person ranking; the Maintenance L10's per-person ranking is covered by layout and unit tests.
test("facilitator numbering: one person numbers the list, the other sees it and moves a number; the old shared rank is not shown as current", async ({ browser, baseURL }) => {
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
  const top = (p: typeof curt.page) => p.getByRole("list", { name: "This meeting's 1, 2 and 3" });
  await expect(curt.page.getByRole("region", { name: "Everyone's top three" })).toHaveCount(0);
  await expect(curt.page.getByRole("button", { name: /^Rank by you/ })).toHaveCount(0);
  // The fixture's old shared rank 1 (issue two) is not this meeting's number.
  await expect(top(curt.page).getByTestId("number-pill")).toHaveCount(0);
  await curt.page.getByRole("button", { name: "1: Sample open issue one" }).click();
  await expect(top(curt.page).getByRole("listitem").first()).toContainText("Priority 1 Sample open issue one");
  // The #1 is worked first: its discussion notes are open.
  await expect(top(curt.page).getByRole("listitem").first().getByLabel("Discussion notes")).toBeVisible();
  await expect(curt.page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");

  const marissa = await as("Marissa");
  await expect(top(marissa.page).getByRole("listitem").first()).toContainText("Priority 1 Sample open issue one");
  // Giving 1 to issue two takes it off issue one.
  await marissa.page.getByRole("button", { name: "1: Sample open issue two" }).click();
  await marissa.page.getByRole("button", { name: "2: Sample open issue one" }).click();
  await expect(top(marissa.page).getByRole("listitem")).toHaveText([/Priority 1 Sample open issue two/, /Priority 2 Sample open issue one/]);
  await expect(marissa.page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");

  // Curt reloads and sees the same numbers; pressing 2 again clears it.
  await curt.page.reload();
  await curt.page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
  await expect(top(curt.page).getByRole("listitem")).toHaveText([/Priority 1 Sample open issue two/, /Priority 2 Sample open issue one/]);
  await curt.page.getByRole("button", { name: "2: Sample open issue one" }).click();
  await expect(top(curt.page).getByRole("listitem")).toHaveText([/Priority 1 Sample open issue two/]);
  await curt.context.close();
  await marissa.context.close();
});

test("recap delete: hidden from a meeting member who is not an admin; an admin deletes after confirming", async ({ browser, baseURL }) => {
  // A member (fixture-viewer cookie) who is not a hub admin: no Delete buttons.
  const member = await browser.newContext();
  await member.addCookies([{ name: "fixture-viewer", value: "Marissa", url: baseURL! }]);
  const mp = await member.newPage();
  await mp.goto("/meetings/recaps");
  await expect(mp.getByRole("region", { name: /recap/ }).first()).toBeVisible();
  await expect(mp.getByRole("button", { name: /^Delete the / })).toHaveCount(0);
  await member.close();

  // The default fixture viewer is an admin.
  // On the per-meeting recaps view (the meeting picker), the button is there too, and the filter is kept after deleting.
  const admin = await browser.newContext();
  const page = await admin.newPage();
  await page.goto("/meetings/recaps?meeting=leadership");
  const cards = page.getByRole("region", { name: /recap/ });
  // Count only once the list has loaded (counting right away can see no cards yet).
  await expect(cards.first()).toBeVisible();
  const before = await cards.count();
  const first = page.getByRole("button", { name: /^Delete the .* recap from / }).first();
  const name = (await first.getAttribute("aria-label"))!;
  await first.click();
  const dialog = page.getByRole("dialog", { name: `${name}?` });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete recap" }).click();
  await expect(page.getByTestId("recap-deleted")).toHaveText("Recap deleted. An admin can restore it.");
  await expect(page).toHaveURL(/meeting=leadership/);
  await expect(page.getByRole("button", { name: "Export PDF: Leadership L10 recaps" })).toBeVisible();
  await expect(cards).toHaveCount(before - 1);
  await admin.close();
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
