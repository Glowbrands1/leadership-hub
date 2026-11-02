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
