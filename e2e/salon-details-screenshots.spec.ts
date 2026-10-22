import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";

// Review captures of the migrated interface: `npm run test:e2e:salon -- salon-details-screenshots`.
// Written to screenshots/ (git-ignored); they show real data, so share them privately.
const available = existsSync(path.join(process.cwd(), "data/private/salon-details.json"));

const VIEWS = [
  ["portfolio", "salon=PORTFOLIO&tab=portfolio"],
  ["portfolio-leases", "salon=PORTFOLIO&tab=portleases"],
  ["portfolio-hvac", "salon=PORTFOLIO&tab=porthvac"],
  ["portfolio-gaps", "salon=PORTFOLIO&tab=allgaps"],
  ["lincoln-o-plan-rm15", "salon=NE-LO&tab=plan&room=15"],
  ["kearney-equipment", "salon=NE-KEA&tab=equipment"],
  ["st-joseph-plan", "salon=MO-STJ&tab=plan"],
  ["st-joseph-overview", "salon=MO-STJ&tab=overview"],
  ["grand-island-hvac", "salon=NE-GI&tab=hvac"],
  ["omaha-pacific-lease", "salon=NE-OP&tab=lease"],
];

for (const [name, q] of VIEWS) {
  test(`capture ${name} @mobile`, async ({ page }, info) => {
    test.skip(!available, "Private dataset not present");
    await page.goto(`/salon?${q}`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `screenshots/salon-details/${info.project.name}/${name}.png`, fullPage: true });
  });
}
