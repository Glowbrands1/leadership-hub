import { test } from "@playwright/test";

// Full-page captures for design review: `npm run test:e2e -- screenshots`.
const PAGES = ["/", "/l10", "/business-plan", "/org-chart", "/salon", "/leases", "/financials"];

for (const path of PAGES) {
  test(`capture ${path} @mobile`, async ({ page }, info) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const name = path === "/" ? "home" : path.slice(1);
    await page.screenshot({ path: `screenshots/${info.project.name}/${name}.png`, fullPage: true });
  });
}
