import { expect, test } from "@playwright/test";

// The sidebar's Meetings item opens the meetings list as a pop-up over the current page (the owner's request,
// 15 Nov 2026): out from the sidebar's edge on a desktop, a full-screen sheet on a phone. Read-only.

test("desktop (1440x900): the pop-up opens over Home from the sidebar's edge; +N is not clipped; a meeting link goes there", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const sidebar = (await page.locator("aside").first().boundingBox())!;
  const item = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Meetings" });
  const itemBox = (await item.boundingBox())!;
  await item.click();
  const dialog = page.getByRole("dialog", { name: "Meetings" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("searchbox", { name: "Search by title or attendee" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/); // still on Home
  // Measured once the slide-in has finished.
  // Compact (the owner's feedback, 15 Nov 2026): just right of the sidebar, about 440px wide, level with the Meetings item,
  // and only as tall as its rows (five meetings here), not the window's full height.
  await expect.poll(async () => Math.round((await dialog.boundingBox())!.x)).toBe(Math.round(sidebar.x + sidebar.width) + 8);
  const box = (await dialog.boundingBox())!;
  expect(Math.round(box.width)).toBe(440);
  expect(Math.abs(box.y - itemBox.y)).toBeLessThanOrEqual(12);
  expect(box.height).toBeLessThan(900 - box.y);
  expect(box.height).toBeLessThan(600);
  // The search sits on the header row, beside ✕.
  const search = (await dialog.getByRole("searchbox", { name: "Search by title or attendee" }).boundingBox())!;
  const close = (await dialog.getByRole("button", { name: "Close meetings" }).boundingBox())!;
  expect(Math.abs(search.y + search.height / 2 - (close.y + close.height / 2))).toBeLessThanOrEqual(2);
  expect(search.x).toBeLessThan(close.x);
  // Only the page right of the sidebar is dimmed and blurred; the navigation stays readable.
  const dim = (await page.getByTestId("meetings-flyout-dim").boundingBox())!;
  expect(Math.round(dim.x)).toBe(Math.round(sidebar.x + sidebar.width));
  // The +N list on the last row is on top of everything, inside the pop-up too.
  const more = dialog.getByRole("button", { name: /^Show all \d+ attendees of / }).last();
  await more.click();
  const list = page.getByRole("list", { name: /^All attendees of / });
  await expect(list).toBeVisible();
  for (const item of await list.getByRole("listitem").all()) {
    const b = (await item.boundingBox())!;
    const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[aria-label^='All attendees of']"), [b.x + b.width / 2, b.y + b.height / 2]);
    expect(onTop).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("meetings-flyout-1440.png") });
  await page.keyboard.press("Escape"); // closes the +N list
  await dialog.getByRole("link", { name: "STC DM L10" }).click();
  await expect(page).toHaveURL(/\/meetings\/stc-dm$/);
  await expect(page.getByRole("dialog", { name: "Meetings" })).toHaveCount(0);
});

test("phone (390x844): the pop-up is a full-screen sheet; the close button closes it", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Meetings" }).click();
  const dialog = page.getByRole("dialog", { name: "Meetings" });
  await expect(dialog.getByRole("searchbox", { name: "Search by title or attendee" })).toBeVisible();
  // Measured once the slide-in has finished.
  await expect.poll(async () => { const b = (await dialog.boundingBox())!; return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }).toEqual([0, 0, 390, 844]);
  await page.screenshot({ path: testInfo.outputPath("meetings-flyout-390.png") });
  await dialog.getByRole("button", { name: "Close meetings" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});
