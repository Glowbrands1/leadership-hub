import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Fidelity check: Marissa's published page and the Hub's migrated page, rendered
 * from the same data, must show the same content on every salon and tab.
 *
 * Runs only where the private originals and dataset exist (git-ignored), against
 * the SALON_V2=on build: `npm run build:salon-v2 && npm run test:e2e:salon`.
 */
const ROOT = process.cwd();
const ORIGINAL = path.join(ROOT, "data/private/salon-import/originals/STC_Salon_Details.html");
const DATASET = path.join(ROOT, "data/private/salon-details.json");
const available = existsSync(ORIGINAL) && existsSync(DATASET);

const SALON_TABS = ["overview", "plan", "equipment", "dims", "systems", "hvac", "gaps", "lease", "docs", "wiring", "vendors"];
const PORT_TABS = ["portfolio", "portleases", "porthvac", "allgaps", "models"];

// Sentences re-worded for the Hub (they addressed the original page's author); mapped back before comparing.
const REWORDED: [string, string][] = [
  [
    "Send the answers to Marissa so the source sheet can be updated.",
    "Send me the answers and I'll fold them in.",
  ],
  [
    "Files are kept in Desktop\\Claude\\Leases and have not been uploaded to the Hub yet. Equipment manuals, permits, inspection reports and photos aren't collected yet.",
    "Files live in Desktop\\Claude\\Leases on your computer. Equipment manuals, permits, inspection reports and photos aren't collected yet; send them and they'll land here.",
  ],
  [
    "update the Lease Portfolio Master so the next import carries it here.",
    "tell me and I'll update both the master and this page.",
  ],
];

// Approved label correction: files spelled "Addemdum" are amendments; the original tags them "Notice".
// Matches the squashed "<type tag><city><section number>Addemdum…" text of a document row.
const CORRECTED_LABEL = /Amendment(?=[A-Za-z]+\d+(?:\.\d+)?Addemdum)/g;

const squash = (t: string) => t.replace(/\s+/g, "").trim();
const unreword = (t: string) =>
  REWORDED.reduce((acc, [hub, orig]) => acc.split(squash(hub)).join(squash(orig)), t).replace(CORRECTED_LABEL, "Notice");

/** Text of an element, minus Hub additions, with whitespace removed (layout differs, words must not). */
async function textOf(page: Page, selector: string) {
  return page.$eval(selector, (el) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll("[data-hub-addition]").forEach((n) => n.remove());
    return c.textContent ?? "";
  });
}

/** Every rect and text position in the floor plan, minus Hub additions. */
async function planGeometry(page: Page, selector: string) {
  return page.$eval(selector, (svg) => {
    const c = svg.cloneNode(true) as SVGElement;
    c.querySelectorAll("[data-hub-addition]").forEach((n) => n.remove());
    const rects = [...c.querySelectorAll("rect")].map((r) => ["x", "y", "width", "height"].map((a) => Number(r.getAttribute(a)).toFixed(3)).join(","));
    const texts = [...c.querySelectorAll("text")].map((t) => `${Number(t.getAttribute("x")).toFixed(3)},${Number(t.getAttribute("y")).toFixed(3)}:${t.textContent}`);
    return { viewBox: c.getAttribute("viewBox"), rects, texts };
  });
}

test.describe("Salon Details parity with Marissa's page", () => {
  test.skip(!available, "Private originals or dataset not present in this environment");
  test.use({ timezoneId: "America/Chicago" });

  const codes = available ? (Object.keys(JSON.parse(readFileSync(DATASET, "utf8")).SALONS) as string[]) : [];

  for (const code of ["PORTFOLIO", ...codes]) {
    test(`${code}: every tab matches the original`, async ({ browser }) => {
      const tabs = code === "PORTFOLIO" ? PORT_TABS : SALON_TABS;
      const original = await browser.newPage();
      await original.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
      await original.goto(`file://${ORIGINAL}${code === "PORTFOLIO" ? "" : "#" + code}`);
      const hub = await browser.newPage();

      for (const tab of tabs) {
        await original.click(`#tabs .tab[data-tab="${tab}"]`);
        await hub.goto(`/salon?salon=${code}&tab=${tab}`);
        await expect(hub.locator("#stc-panel")).toHaveAttribute("data-panel", tab);

        const want = squash(await textOf(original, `[data-panel="${tab}"]`));
        const got = unreword(squash(await textOf(hub, "#stc-panel")));
        expect(got, `${code} / ${tab} panel text`).toBe(want);

        if (tab === "plan") {
          expect(await planGeometry(hub, ".plan svg"), `${code} floor plan geometry`).toEqual(await planGeometry(original, ".plan svg"));
        }
      }
      expect(squash(await textOf(hub, "#head")), `${code} header`).toBe(squash(await textOf(original, "#head")));
      expect(squash(await textOf(hub, "#salonList")), "salon rail").toBe(squash(await textOf(original, "#salonList")));
      await original.close();
      await hub.close();
    });
  }
});
