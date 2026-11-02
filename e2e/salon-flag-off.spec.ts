import { expect, test } from "@playwright/test";

// The default build (SALON_V2 off) must keep the original Salon page and expose nothing new.
test("with SALON_V2 off, /salon is the original page", async ({ page }) => {
  await page.goto("/salon");
  await expect(page.getByRole("heading", { level: 1, name: "Omaha West" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText(["Floorplan", "HVAC", "Team", "Documents"]);
  await expect(page.getByTestId("salon-details")).toHaveCount(0);
});

test("with SALON_V2 off, the migrated interface's route does not exist", async ({ request }) => {
  const res = await request.get("/salon/details");
  expect(res.status()).toBe(404);
  expect(await res.text()).not.toContain("salon-details");
});
