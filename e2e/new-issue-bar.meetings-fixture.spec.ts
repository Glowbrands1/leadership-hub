import { expect, test, type Locator, type Page } from "@playwright/test";

// The owner (15 Nov 2026): "why is the issue at the bottom? It should be at the top, after Round-robin: check off". The
// New Issue bar was pinned to the bottom of the window across its full width, over the app's sidebar. It is now inline
// in the main column: right under the round-robin banner on the segue page, right after the title and hint elsewhere.

const box = async (l: Locator) => (await l.boundingBox())!;
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function expectInMainColumn(page: Page, where: string) {
  const bar = page.getByRole("form", { name: "New Issue" });
  await expect(bar, where).toBeVisible();
  const b = await box(bar);
  expect(await bar.evaluate((el) => getComputedStyle(el).position), where).not.toBe("fixed");
  // Inside the main column (the column with the section title), never under or past the sidebar.
  const title = page.getByRole("heading", { level: 2 }).filter({ hasNot: page.locator("[hidden]") }).last();
  const column = title.locator("xpath=../..");
  const c = await box(column);
  expect(b.x, where).toBeGreaterThanOrEqual(c.x - 1);
  expect(b.x + b.width, where).toBeLessThanOrEqual(c.x + c.width + 1);
  // The app's sidebar, where the page has one (Ask Sunny and Ask Bubbles always do; the Hub's meeting pages may not).
  for (const sidebar of await page.locator("aside:not([data-side-panel])").all()) {
    if (await sidebar.isVisible()) expect(overlaps(b, await box(sidebar)), `${where}: the bar overlaps the sidebar`).toBe(false);
  }
  // Full width of the main column only, not of the window.
  expect(b.width, where).toBeLessThan(page.viewportSize()!.width);
  expect(overlaps(b, await box(page.getByRole("region", { name: "Agenda" }))), `${where}: the bar overlaps the agenda`).toBe(false);
  return b;
}

for (const [label, size] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`${label} (${size.width}px): the New Issue bar is inline, after the round-robin banner and after each page's hint`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await page.goto("/meetings/stc-dm");
    // The segue page: directly below the round-robin banner, above the attendee cards.
    const banner = page.getByText("Round-robin: check off each attendee as they share.");
    const bar = await expectInMainColumn(page, "segue");
    const bannerBox = await box(banner.locator(".."));
    expect(bar.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height - 1);
    expect(bar.y - (bannerBox.y + bannerBox.height)).toBeLessThan(40);
    await page.screenshot({ path: testInfo.outputPath(`new-issue-bar-${size.width}.png`) });
    // Every other page: right after the title and hint.
    for (const section of [/Scorecard/, /· IDS/, /To-do List/]) {
      await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: section }).first().click();
      const b = await expectInMainColumn(page, `${section}`);
      const hint = page.getByRole("heading", { level: 2 }).last().locator("xpath=following-sibling::p[1]");
      const h = await box(hint);
      expect(b.y, `${section}`).toBeGreaterThanOrEqual(h.y + h.height - 1);
      expect(b.y - (h.y + h.height), `${section}`).toBeLessThan(40);
    }
  });
}
