import { expect, test } from "@playwright/test";

// The Meetings page's "+N" attendee list opens on top of everything and wholly on screen, also on the last row of the
// panel. It was once clipped by the glass card below the panel (the owner's report, 15 Nov 2026). Read-only.

test('the "+N" attendee list on the last row is fully visible, above the cards below (1440x900)', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/meetings");
  const rows = page.getByRole("region", { name: "Meetings" }).getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Show all \d+ attendees of / }) });
  const last = rows.last();
  await last.scrollIntoViewIfNeeded();
  const more = last.getByRole("button", { name: /^Show all \d+ attendees of / });
  const label = (await more.getAttribute("aria-label"))!;
  const count = Number(/Show all (\d+)/.exec(label)![1]);
  await more.click();
  const list = page.getByRole("list", { name: label.replace(/^Show all \d+ attendees of /, "All attendees of ") });
  await expect(list).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(count);
  const box = (await list.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  // Nothing covers it: the topmost element at every name is the list itself.
  for (const item of await list.getByRole("listitem").all()) {
    const b = (await item.boundingBox())!;
    const onTop = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return !!el?.closest("[aria-label^='All attendees of']");
    }, [b.x + b.width / 2, b.y + b.height / 2]);
    expect(onTop, (await item.textContent()) ?? "").toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("meetings-plus-n-1440.png") });
});
