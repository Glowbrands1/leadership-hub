import { expect, test } from "@playwright/test";

// Meeting Notes (the DM L10s' shared notes pad) opens as a panel on the right of the screen, with its title, at desktop
// and phone width. It once opened inside the agenda card instead: a fixed panel there was pinned to the card (its glass
// backdrop-filter) and showed on the left, half off-screen (the owner's report, 15 Nov 2026). Synthetic fixture data;
// the panel is opened and closed without typing, so nothing is saved.

for (const [label, size] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`Meeting Notes opens on the right with its title (${label}, ${size.width}px)`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await page.goto("/meetings/stc-dm");
    await page.getByRole("region", { name: "Agenda" }).getByRole("button", { name: /Meeting Notes/ }).click();
    const panel = page.getByRole("dialog", { name: "Meeting Notes" });
    await expect(panel).toBeVisible();
    const heading = panel.getByRole("heading", { name: "Meeting Notes" });
    await expect(heading).toBeVisible();
    await expect(panel.getByRole("button", { name: "Close meeting notes" })).toBeVisible();
    const box = (await panel.boundingBox())!;
    const title = (await heading.boundingBox())!;
    // Fixed to the viewport's right edge, full height, wholly on screen; on a phone it is a full-width sheet.
    expect(Math.round(box.x + box.width)).toBe(size.width);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.height)).toBe(size.height);
    if (label === "desktop") expect(box.x).toBeGreaterThanOrEqual(size.width / 2 - 1);
    else expect(Math.round(box.width)).toBe(size.width);
    // The title is inside the panel and on screen.
    expect(title.x).toBeGreaterThanOrEqual(box.x);
    expect(title.x + title.width).toBeLessThanOrEqual(size.width);
    await page.screenshot({ path: testInfo.outputPath(`meeting-notes-${label}.png`) });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });
}
