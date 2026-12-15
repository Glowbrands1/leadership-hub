import { expect, test } from "@playwright/test";

// The Hub on a phone (a leadership member's request via the owner, 16 Nov 2026: "Can we make the leadership hub accessible on a
// mobile device? … don't have access to the individual tabs"). At 390x844 every tab is reachable from a slim sticky bar's
// Menu, and no page scrolls sideways. From 847px the sidebar is exactly as before.

const PAGES = ["/", "/meetings", "/business-plan", "/business-plan/reference", "/meetings/tracker", "/org-chart", "/salon", "/leases", "/financials", "/reporting", "/notifications", "/account/password"];

test.describe("phone (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const path of PAGES) {
    test(`${path}: opens on the phone (no redirect), the bar is at most 56px, nothing scrolls sideways`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(path);
      const bar = page.locator("aside").first();
      await expect(bar).toBeVisible();
      expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(56);
      // Opaque on a phone, so page text never shows through it while scrolling (QA, 16 Nov 2026); desktop keeps the glass.
      const bg = await bar.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg, `${path} bar background`).toMatch(/^rgb\(/); // rgb(…), not rgba(… , <1)
      await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
      const [scrollW, clientW] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(scrollW, `${path} scrolls sideways`).toBe(clientW);
    });
  }

  test("the Menu opens every tab, closes on Esc (focus back on Menu), on a tap outside, and on a link; Meetings goes to /meetings", async ({ page }) => {
    await page.goto("/");
    const menu = page.getByRole("button", { name: "Menu" });
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav).toBeHidden(); // closed: only the bar shows
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link")).toHaveText(["Home", "Meetings", "Business Plan", "Reference", "Quarterly Tracker", "Org Chart", "Salon Details", "Leases", "Financials"]);
    await expect(page.getByRole("link", { name: "Change password" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Switch app/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await page.getByTestId("hub-menu-backdrop").click({ position: { x: 195, y: 700 } });
    await expect(nav).toBeHidden();
    await menu.click();
    await nav.getByRole("link", { name: "Meetings" }).click();
    await expect(page).toHaveURL(/\/meetings$/);
    await expect(page.getByRole("dialog", { name: "Meetings" })).toHaveCount(0);
    await expect(nav).toBeHidden();
  });

  test("the bar stays at the top while scrolling; the Locations table is stacked cards, nothing cut off", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.screenshot({ path: testInfo.outputPath("phone-home.png") });
    const table = page.getByRole("table", { name: "Sun Tan City locations" });
    const first = table.getByRole("row").nth(1);
    const box = (await first.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    // Each card labels its fields (the column name, drawn from data-label).
    const label = await first.locator('td[data-label="State"]').evaluate((td) => getComputedStyle(td, "::before").content);
    expect(label).toBe('"State"');
    // Every field, numbers included, starts at its column's left edge (the owner's report, 16 Nov 2026: right-aligned
    // MTD sales / tans did not line up with the other fields).
    const aligns = await first.locator("td").evaluateAll((tds) => tds.map((td) => getComputedStyle(td).textAlign));
    expect(new Set(aligns)).toEqual(new Set(["left"]));
    await page.evaluate(() => window.scrollTo(0, 800));
    expect((await page.locator("aside").first().boundingBox())!.y).toBe(0);
    // The assistant bubble is 48px on a phone, in the corner (the owner's screenshots, 16 Nov 2026).
    const bubble = (await page.getByTestId("assistant-launcher").boundingBox())!;
    expect([Math.round(bubble.width), Math.round(bubble.height)]).toEqual([48, 48]);
    expect(390 - (bubble.x + bubble.width)).toBeLessThanOrEqual(16);
    expect(844 - (bubble.y + bubble.height)).toBeLessThanOrEqual(16);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.screenshot({ path: testInfo.outputPath("phone-menu.png") });
  });
});

test("desktop (1360px): the sidebar is the rail as before; no Menu button", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  const rail = (await page.locator("aside").first().boundingBox())!;
  expect([Math.round(rail.x), Math.round(rail.y), Math.round(rail.width)]).toEqual([24, 24, 224]);
  // The rail keeps its translucent glass on desktop.
  expect(await page.locator("aside").first().evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/^rgba\(.*, 0\.\d+\)$/);
});
