import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Salon Details as published: SALON_V2=on with SALON_DATA_SOURCE=sample, the
 * fictional sample set (src/lib/salon/sample-dataset.json).
 *   npm run build:salon-v2 && npm run test:e2e:sample
 */
interface Disc {
  id: string;
  rooms?: { salon: string; room: string }[];
  hvacTags?: string[];
  documents?: { salon: string; file: string }[];
}
const sample = JSON.parse(readFileSync(path.join(process.cwd(), "src/lib/salon/sample-dataset.json"), "utf8")) as {
  SALONS: Record<string, { name: string; rooms: unknown[]; hvac: { tag: string; retired: boolean }[] }>;
  HUB: { discrepancies: Disc[] };
};
const codes = Object.keys(sample.SALONS);
const SALON_TABS = ["overview", "plan", "equipment", "dims", "systems", "hvac", "gaps", "lease", "docs", "wiring", "vendors"];
const PORT_TABS = ["portfolio", "portleases", "porthvac", "allgaps", "models"];
const AXE = readFileSync(path.join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

test.describe("Salon Details with sample data", () => {
  test("says it is sample data on every view", async ({ page }) => {
    for (const q of ["", `?salon=${codes[0]}&tab=plan`, `?salon=${codes[2]}&tab=lease`]) {
      await page.goto(`/salon${q}`);
      await expect(page.getByTestId("salon-details")).toHaveAttribute("data-sample", "true");
      await expect(page.locator(".hub-banner .sample-tag")).toHaveText("Sample data");
      await expect(page.locator(".hub-banner")).toContainText("not company data");
    }
  });

  test("every salon and tab renders, with each salon's full floor plan", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/salon");
    for (const code of ["PORTFOLIO", ...codes]) {
      if (code === "PORTFOLIO") await page.getByRole("button", { name: /^Portfolio ·/ }).click();
      else await page.locator(`#salonList [data-salon="${code}"]`).click();
      for (const tab of code === "PORTFOLIO" ? PORT_TABS : SALON_TABS) {
        await page.locator(`.tab[data-tab="${tab}"]`).click();
        await expect(page.locator("#stc-panel")).toHaveAttribute("data-panel", tab);
        await expect(page.locator("#stc-panel")).not.toBeEmpty();
        if (tab === "plan") await expect(page.locator(".plan .rm")).toHaveCount(sample.SALONS[code].rooms.length);
      }
      if (code !== "PORTFOLIO") await expect(page.getByRole("heading", { level: 2 })).toHaveText(sample.SALONS[code].name);
    }
    expect(errors).toEqual([]);
  });

  test("the Hub sidebar's Salon Details link opens it", async ({ page }) => {
    await page.goto("/");
    const link = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Salon Details", exact: true });
    await link.click();
    await expect(page).toHaveURL(/\/salon/);
    await expect(page.getByTestId("salon-details")).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
  });

  test("floor-plan rooms respond to click and keyboard", async ({ page }) => {
    await page.goto(`/salon?salon=${codes[0]}&tab=plan`);
    const rooms = page.locator(".plan .rm");
    await rooms.nth(3).click();
    await expect(rooms.nth(3)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#detail .rmtitle h3")).not.toBeEmpty();
    await rooms.nth(0).focus();
    await page.keyboard.press("Enter");
    await expect(rooms.nth(0)).toHaveAttribute("aria-pressed", "true");
  });

  test("discrepancies are flagged where they apply and listed together", async ({ page }) => {
    for (const d of sample.HUB.discrepancies) {
      for (const r of d.rooms ?? []) {
        await page.goto(`/salon?salon=${r.salon}&tab=plan&room=${r.room}`);
        const room = page.locator(`.plan .rm[data-room="${r.room}"]`);
        await expect(room).toHaveAccessibleDescription(new RegExp(`Awaiting confirmation: .*${d.id}`));
        await expect(page.locator("#detail .pend-box > .pend").filter({ hasText: new RegExp(`· ${d.id}$`) })).toBeVisible();
      }
      for (const tag of d.hvacTags ?? []) {
        const salon = codes.find((c) => sample.SALONS[c].hvac.some((u) => u.tag === tag))!;
        await page.goto(`/salon?salon=${salon}&tab=hvac`);
        await expect(page.locator(".hv").filter({ hasText: tag }).locator(".pend")).toContainText(d.id);
      }
      for (const doc of d.documents ?? []) {
        await page.goto(`/salon?salon=${doc.salon}&tab=docs`);
        await expect(page.locator(".doclist li").filter({ hasText: doc.file.replace(/^Updates\//, "") }).locator(".pend")).toContainText(d.id);
      }
    }
    await page.goto("/salon?salon=PORTFOLIO&tab=allgaps");
    await expect(page.locator(".pend-box")).toHaveCount(sample.HUB.discrepancies.length);
  });

  test("shareable links and reloads land on the same view", async ({ page }) => {
    await page.goto(`/salon?salon=${codes[3]}&tab=lease`);
    await page.reload();
    await expect(page.getByRole("tab", { name: "Lease" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(sample.SALONS[codes[3]].name);
  });

  test("responses are private and not indexed", async ({ page, request }) => {
    const res = await request.get("/salon");
    expect(res.headers()["cache-control"]).toMatch(/no-store/);
    await page.goto("/salon");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("no company data in any page or data response", async ({ request }) => {
    const privateFile = path.join(process.cwd(), "data/private/salon-details.json");
    test.skip(!existsSync(privateFile), "Private dataset not present: nothing to compare against");
    const real = JSON.parse(readFileSync(privateFile, "utf8")) as {
      SALONS: Record<string, { name: string; address: string; phone: string; hvac: { sn: string }[]; rooms: { equip?: { sn: string }[] }[] }>;
      LEASES: Record<string, { landlord: string }>;
    };
    const needles = new Set<string>();
    for (const [code, s] of Object.entries(real.SALONS)) {
      [code, s.name, s.address, s.phone].forEach((v) => v && v.length >= 5 && needles.add(v));
      s.hvac.forEach((u) => u.sn.length >= 6 && needles.add(u.sn));
      s.rooms.forEach((r) => r.equip?.forEach((e) => e.sn.length >= 6 && needles.add(e.sn)));
    }
    Object.values(real.LEASES).forEach((l) => l.landlord.length >= 6 && needles.add(l.landlord));
    for (const q of ["", ...codes.flatMap((c) => SALON_TABS.slice(0, 9).map((t) => `?salon=${c}&tab=${t}`))]) {
      for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
        const body = await (await request.get(`/salon${q}`, { headers })).text();
        const found = [...needles].filter((n) => body.includes(n));
        expect(found.length, `${q || "/salon"}${"RSC" in headers ? " (data request)" : ""}`).toBe(0);
      }
    }
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`accessibility (${scheme}): no serious issues`, async ({ page }) => {
      test.setTimeout(240_000);
      const views = [...PORT_TABS.map((t) => `salon=PORTFOLIO&tab=${t}`), ...codes.flatMap((c) => SALON_TABS.slice(0, 9).map((t) => `salon=${c}&tab=${t}`))];
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: scheme });
      for (const q of views) {
        await page.goto(`/salon?${q}`);
        await page.waitForLoadState("networkidle");
        await page.mouse.move(0, 0);
        await page.addScriptTag({ content: AXE });
        const serious = await page.evaluate(async () => {
          // @ts-expect-error axe is injected above
          const r = await window.axe.run(document.querySelector("[data-testid=salon-details]"));
          return r.violations
            .filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical")
            .map((v: { id: string; nodes: { target: string[] }[] }) => ({
              id: v.id,
              // Known exception, kept by decision: retired HVAC units keep the original faded style.
              targets: v.nodes.map((n) => n.target[0]).filter((t) => !document.querySelector(t)?.closest('.hv.retired, tr[style*="opacity"]')),
            }))
            .filter((v: { targets: string[] }) => v.targets.length);
        });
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

  test("phones: the salon picker switches salons and the banner stays visible @mobile", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Phone layout only");
    await page.goto("/salon");
    await expect(page.locator(".hub-banner .sample-tag")).toBeVisible();
    const picker = page.getByLabel("Salon", { exact: true });
    await expect(picker).toBeVisible();
    await expect(page.locator("#salonList")).toBeHidden();
    await picker.selectOption(codes[4]);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(sample.SALONS[codes[4]].name);
  });
});
