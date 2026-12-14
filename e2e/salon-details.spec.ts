import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Migrated Salon Details interface (SALON_V2=on) on the real dataset.
 * Expectations are read from the private dataset at run time so no salon data is
 * written into this file; the suite skips where the dataset is absent.
 */
const DATASET = path.join(process.cwd(), "data/private/salon-details.json");
const available = existsSync(DATASET);

interface Disc {
  id: string;
  status: string;
  rooms?: { salon: string; room: string }[];
  hvacTags?: string[];
}
const data = available
  ? (JSON.parse(readFileSync(DATASET, "utf8")) as { SALONS: Record<string, { name: string; hvac: { tag: string }[] }>; HUB: { discrepancies: Disc[] } })
  : { SALONS: {}, HUB: { discrepancies: [] } };
const codes = Object.keys(data.SALONS);
const SALON_TABS = ["overview", "plan", "equipment", "dims", "systems", "hvac", "gaps", "wiring", "vendors"];
const PORT_TABS = ["portfolio", "porthvac", "allgaps", "models"];
const AXE = readFileSync(path.join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

test.describe("Salon Details (SALON_V2)", () => {
  test.skip(!available, "Private dataset not present in this environment");

  test("every salon and tab renders without errors", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/salon");
    for (const code of ["PORTFOLIO", ...codes]) {
      if (code === "PORTFOLIO") await page.getByRole("button", { name: /^Portfolio ·/ }).click();
      else await page.locator(`#salonList [data-salon="${code}"]`).click();
      for (const tab of code === "PORTFOLIO" ? PORT_TABS : SALON_TABS) {
        await page.locator(`.tab[data-tab="${tab}"]`).click();
        await expect(page.locator("#stc-panel")).toHaveAttribute("data-panel", tab);
        await expect(page.locator("#stc-panel")).not.toBeEmpty();
      }
      if (code !== "PORTFOLIO") await expect(page.getByRole("heading", { level: 2 })).toHaveText(data.SALONS[code].name);
    }
    expect(errors).toEqual([]);
  });

  test("the sidebar's Salon Details link opens the migrated interface", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Salon Details", exact: true }).click();
    await expect(page).toHaveURL(/\/salon/);
    await expect(page.getByTestId("salon-details")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Salon Details", exact: true })).toHaveAttribute("aria-current", "page");
  });

  test("floor-plan rooms respond to click and keyboard", async ({ page }) => {
    for (const code of codes) {
      await page.goto(`/salon?salon=${code}&tab=plan`);
      const rooms = page.locator(".plan .rm");
      const n = await rooms.count();
      expect(n, `${code} rooms`).toBeGreaterThan(0);
      const last = rooms.nth(n - 1);
      await last.click();
      await expect(last).toHaveAttribute("aria-pressed", "true");
      await rooms.nth(0).focus();
      await page.keyboard.press("Enter");
      await expect(rooms.nth(0)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#detail .rmtitle h3")).not.toBeEmpty();
    }
  });

  test("every disputed or pending room and HVAC unit is flagged, with its discrepancy shown", async ({ page }) => {
    for (const d of data.HUB.discrepancies) {
      for (const r of d.rooms ?? []) {
        await page.goto(`/salon?salon=${r.salon}&tab=plan&room=${r.room}`);
        const room = page.locator(`.plan .rm[data-room="${r.room}"]`);
        await expect(room, `${d.id} ${r.salon} Rm ${r.room}`).toHaveAccessibleDescription(new RegExp(`Awaiting confirmation: .*${d.id}`));
        await expect(room.locator(".pmark")).toHaveCount(1);
        await expect(page.locator("#detail .pend-box > .pend").filter({ hasText: new RegExp(`· ${d.id}$`) })).toBeVisible();
      }
      for (const tag of d.hvacTags ?? []) {
        const salon = codes.find((c) => data.SALONS[c].hvac.some((u) => u.tag === tag))!;
        await page.goto(`/salon?salon=${salon}&tab=hvac`);
        await expect(page.locator(".hv").filter({ hasText: tag }).locator(".pend")).toContainText(d.id);
      }
    }
    await page.goto("/salon?salon=PORTFOLIO&tab=allgaps");
    await expect(page.locator(".pend-box")).toHaveCount(data.HUB.discrepancies.length);
  });

  test("existing and shareable links land on the right view", async ({ page }) => {
    await page.goto("/salon?location=overland-park&tab=hvac");
    await expect(page.getByRole("tab", { name: "HVAC" })).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/salon=KS-OP&tab=hvac/);

    await page.goto("/salon?location=omaha-west");
    await expect(page.getByRole("heading", { level: 2, name: "Portfolio" })).toBeVisible();

    // A salon's lease moved to Leases → STC Lease Book; old Lease-tab links land there.
    await page.goto(`/salon?salon=${codes[0]}&tab=lease`);
    await expect(page).toHaveURL(new RegExp(`/leases/stc\\?salon=${codes[0]}$`));
    await expect(page.getByTestId("stc-lease-file")).toHaveAttribute("data-salon", codes[0]);
    await page.reload();
    await expect(page.getByTestId("stc-lease-file")).toHaveAttribute("data-salon", codes[0]);

    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`/salon#${codes[1]}`);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(data.SALONS[codes[1]].name);
  });

  test("responses are private and not indexed", async ({ page, request }) => {
    const res = await request.get("/salon");
    expect(res.headers()["cache-control"]).toMatch(/no-store/);
    await page.goto("/salon");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`accessibility (${scheme}): no serious issues, including contrast`, async ({ page }) => {
      test.setTimeout(240_000);
      const plan = codes.find((c) => c === "NE-LO") ?? codes[0];
      const views = [
        ...PORT_TABS.map((t) => `salon=PORTFOLIO&tab=${t}`),
        ...SALON_TABS.map((t) => `salon=${plan}&tab=${t}`),
        // HVAC panels vary most between salons (landlord/tenant colors, age flags). Lease panels are checked on the STC Lease Book.
        ...codes.filter((c) => c !== plan).map((c) => `salon=${c}&tab=hvac`),
      ];
      // Settle the page: no transitions (the original honors reduced motion) and no hover state.
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: scheme });
      for (const q of views) {
        await page.goto(`/salon?${q}`);
        await page.waitForLoadState("networkidle");
        await page.mouse.move(0, 0);
        await page.addScriptTag({ content: AXE });
        const violations = await page.evaluate(async () => {
          // @ts-expect-error axe is injected above
          const r = await window.axe.run(document.querySelector("[data-testid=salon-details]"));
          return r.violations.map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => ({
            id: v.id,
            impact: v.impact,
            // Known exception, kept by decision (Oct 22, 2026): retired HVAC units keep the original design's
            // fade (cards: .retired at 60%, portfolio rows: 55% via the style attribute), so their text is
            // below 4.5:1. Only those elements are skipped; everything else must pass.
            targets: v.nodes.map((n) => n.target[0]).filter((t) => !document.querySelector(t)?.closest('.hv.retired, tr[style*="opacity"]')),
          }));
        });
        const serious = violations.filter((v: { impact: string; targets: string[] }) => (v.impact === "serious" || v.impact === "critical") && v.targets.length);
        expect(serious, q).toEqual([]);
      }
    });
  }

  test("phones: no sideways scrolling on any salon or tab @mobile", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Phone layout only");
    test.setTimeout(240_000);
    for (const code of ["PORTFOLIO", ...codes]) {
      await page.goto(`/salon?salon=${code}`);
      for (const tab of code === "PORTFOLIO" ? PORT_TABS : SALON_TABS) {
        await page.locator(`.tab[data-tab="${tab}"]`).click();
        await expect(page.locator("#stc-panel")).toHaveAttribute("data-panel", tab);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${code}/${tab} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
      }
    }
  });

  test("phones: the salon picker switches salons @mobile", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Phone layout only");
    await page.goto("/salon");
    const picker = page.getByLabel("Salon", { exact: true });
    await expect(picker).toBeVisible();
    await expect(page.locator("#salonList")).toBeHidden();
    await picker.selectOption(codes[2]);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(data.SALONS[codes[2]].name);
  });
});
