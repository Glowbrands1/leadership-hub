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
  const admin = await browser.newContext();
  const page = await admin.newPage();
  await page.goto("/meetings/recaps");
  const cards = page.getByRole("region", { name: /recap/ });
  const before = await cards.count();
  const first = page.getByRole("button", { name: /^Delete the .* recap from / }).first();
  const name = (await first.getAttribute("aria-label"))!;
  await first.click();
  const dialog = page.getByRole("dialog", { name: `${name}?` });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete recap" }).click();
  await expect(page.getByTestId("recap-deleted")).toHaveText("Recap deleted. An admin can restore it.");
  await expect(cards).toHaveCount(before - 1);
  await admin.close();
});
