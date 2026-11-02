import { expect, test, type Locator } from "@playwright/test";

// Layout checks in synthetic fixture mode, run by test:e2e:meetings. Read-only: the STC DM meeting is not used by
// the meetings story, and the report only reads.

const box = async (l: Locator) => (await l.boundingBox())!;
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of [390, 360]) {
  test(`IDS add-issue row: the field, Add issue and search do not overlap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/meetings/stc-dm");
    await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
    const field = page.getByRole("textbox", { name: "Identify a new issue" }).or(page.getByRole("combobox", { name: "Identify a new issue" }));
    const add = page.getByRole("button", { name: "Add issue" });
    const search = page.getByRole("searchbox", { name: "Search issues" });
    const [f, a, s] = [await box(field), await box(add), await box(search)];
    expect(overlap(f, a)).toBe(false);
    expect(overlap(f, s)).toBe(false);
    expect(overlap(a, s)).toBe(false);
    // Everything stays on screen, and the controls keep their 44px height.
    for (const b of [f, a, s]) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("IDS add-issue row: one line on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/meetings/stc-dm");
  await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /IDS · Issues/ }).click();
  const field = page.getByRole("textbox", { name: "Identify a new issue" }).or(page.getByRole("combobox", { name: "Identify a new issue" }));
  const [f, s] = [await box(field), await box(page.getByRole("searchbox", { name: "Search issues" }))];
  expect(Math.abs(f.y - s.y)).toBeLessThan(4);
});

test("printed report: every Metrics page after the first repeats the section header", async ({ page }) => {
  await page.goto("/meetings/leadership/report");
  const tables = page.locator(".report-metrics");
  await expect(tables.first()).toBeVisible();
  const owners = await tables.count();
  expect(owners).toBeGreaterThan(1);
  // On screen the repeat is hidden; in print each later owner's page starts with it.
  await expect(page.getByTestId("report-continued").first()).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("report-continued")).toHaveCount(owners - 1);
  for (const band of await page.getByTestId("report-continued").all()) {
    await expect(band).toBeVisible();
    await expect(band).toContainText("Metrics (continued)");
    await expect(band).toContainText("JB & Associates, Leadership L10 ·");
  }
});
