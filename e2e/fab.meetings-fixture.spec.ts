import { expect, test, type Page } from "@playwright/test";

// The Leadership Assistant bubble and a page's own floating buttons share the bottom-right corner. The bubble must
// never cover a page button (e.g. "Add to IDS"), at desktop and phone widths. Synthetic fixture data, read-only.

type Box = { x: number; y: number; width: number; height: number };
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Every visible fixed-position control on the page other than the bubble: its label and box. */
const fixedControls = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a[href], [role=button], input, select, textarea")]
      .filter((el) => el.dataset.testid !== "assistant-launcher")
      .filter((el) => {
        for (let n: HTMLElement | null = el; n; n = n.parentElement) if (getComputedStyle(n).position === "fixed") return true;
        return false;
      })
      .map((el) => ({ label: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(), box: el.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number } }))
      .filter((c) => c.box.width > 0 && c.box.height > 0),
  );

async function expectBubbleClear(page: Page, where: string) {
  const bubble = page.getByTestId("assistant-launcher");
  await expect(bubble).toBeVisible();
  const b = (await bubble.boundingBox())!;
  const vp = page.viewportSize()!;
  // The bubble stays fully on screen.
  expect(b.x + b.width, where).toBeLessThanOrEqual(vp.width);
  expect(b.y + b.height, where).toBeLessThanOrEqual(vp.height);
  for (const c of await fixedControls(page)) expect(intersects(b, c.box), `${where}: the bubble covers "${c.label}"`).toBe(false);
}

for (const [label, size] of [
  ["desktop", { width: 1360, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test.describe(`${label} (${size.width}px)`, () => {
    test.use({ viewport: size });

    // On the BCS GM L10 since 15 Nov 2026: the DM L10s have the New Issue bar instead of Add to IDS (below).
    test("meeting sections: the bubble sits above Add to IDS, never over it", async ({ page }) => {
      await page.goto("/meetings/bcs-gm");
      const fab = page.getByRole("button", { name: "Add to IDS" });
      await expect(fab).toBeVisible();
      const agenda = page.getByRole("region", { name: "Agenda" });
      // The BCS GM L10's own agenda titles. (#83 and #85 merged into main as the BCS GM page with the STC DM L10's
      // Bloom titles, "IDS" and "To-do List", which this page does not have, so the test could not pass.)
      for (const section of [/Scorecard/, /IDS · Issues/, /To-Do List/]) {
        await agenda.getByRole("button", { name: section }).first().click();
        for (const y of ["top", "bottom"] as const) {
          await page.evaluate((to) => window.scrollTo(0, to === "top" ? 0 : document.documentElement.scrollHeight), y);
          const [b, f] = [(await page.getByTestId("assistant-launcher").boundingBox())!, (await fab.boundingBox())!];
          expect(intersects(b, f), `${section} (${y})`).toBe(false);
          // One slot up, on the same right-hand column.
          expect(b.y + b.height).toBeLessThanOrEqual(f.y);
          await expectBubbleClear(page, `${section} (${y})`);
        }
      }
    });

    // Changed on purpose (15 Nov 2026): the New Issue bar is inline at the top of each page now, no longer a bar pinned to
    // the bottom of the window, so the bubble keeps its corner slot and must simply not cover the bar.
    test("a Bloom-style meeting: the New Issue bar is inline and the bubble covers none of it", async ({ page }) => {
      await page.goto("/meetings/stc-dm");
      const bar = page.getByRole("form", { name: "New Issue" });
      await expect(bar).toBeVisible();
      await expect(page.locator("[data-page-fab]")).toHaveCount(0);
      for (const section of [/Scorecard/, /· IDS/, /To-do List/]) {
        await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: section }).first().click();
        for (const y of ["top", "bottom"] as const) {
          await page.evaluate((to) => window.scrollTo(0, to === "top" ? 0 : document.documentElement.scrollHeight), y);
          const [b, f] = [(await page.getByTestId("assistant-launcher").boundingBox())!, (await bar.boundingBox())!];
          expect(intersects(b, f), `${section} (${y})`).toBe(false);
          await expectBubbleClear(page, `${section} (${y})`);
        }
      }
    });

    test("the Leadership meeting, Tracker and Org Chart: no floating control under the bubble", async ({ page }) => {
      for (const path of ["/meetings/leadership", "/meetings/tracker", "/meetings/org-chart"]) {
        await page.goto(path);
        await expectBubbleClear(page, path);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expectBubbleClear(page, `${path} (scrolled)`);
      }
    });
  });
}

test("pages without a floating button keep the bubble in the corner slot", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/meetings/tracker");
  await expect(page.locator("[data-page-fab]")).toHaveCount(0);
  // Wait for the bubble before measuring it: on a cold load it is not on the page yet (null box), a flake on main.
  await expect(page.getByTestId("assistant-launcher")).toBeVisible();
  const b = (await page.getByTestId("assistant-launcher").boundingBox())!;
  expect(900 - (b.y + b.height)).toBeLessThan(28);
});

test("desktop: the open Assistant panel never covers the raised bubble, expanded (the default) or shrunk", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/meetings/stc-dm");
  await page.getByTestId("assistant-launcher").click();
  const panel = page.getByTestId("assistant-panel");
  await expect(panel).toBeVisible();
  const boxes = async () => [(await panel.boundingBox())!, (await page.getByTestId("assistant-launcher").boundingBox())!] as const;
  // Expanded (the default since the panel opens wide): on screen, and beside the bubble rather than over it.
  let [p, b] = await boxes();
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(intersects(p, b), "the expanded panel covers the bubble").toBe(false);
  // Shrunk to the narrow panel: it sits above the bubble.
  await page.getByRole("button", { name: "Shrink panel" }).click();
  await expect(page.getByRole("button", { name: "Expand panel" })).toBeVisible();
  [p, b] = await boxes();
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(p.y + p.height).toBeLessThanOrEqual(b.y);
});
