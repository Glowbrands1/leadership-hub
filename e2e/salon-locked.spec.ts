import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Salon Details as it will be published with Marissa's data: the encrypted copy
 * (SALON_DATA_SOURCE=encrypted) behind the shared password. The server runs with
 * a test password (E2E_SALON_PASSWORD), never the real one.
 *   npm run build:salon-v2 && npm run test:e2e:locked
 */
const PASSWORD = process.env.E2E_SALON_PASSWORD ?? "e2e-only-password";
const DATASET = path.join(process.cwd(), "data/private/salon-details.json");
const available = existsSync(DATASET) && existsSync(path.join(process.cwd(), "data/private/salon-data.key"));

const real = available
  ? (JSON.parse(readFileSync(DATASET, "utf8")) as {
      SALONS: Record<string, { name: string; address: string; hvac: { sn: string }[]; rooms: { equip?: { sn: string }[] }[] }>;
      LEASES: Record<string, { landlord: string }>;
      HUB: { discrepancies: unknown[] };
    })
  : { SALONS: {}, LEASES: {}, HUB: { discrepancies: [] } };
const codes = Object.keys(real.SALONS);

function needles() {
  const out = new Set<string>();
  for (const s of Object.values(real.SALONS)) {
    [s.name, s.address].forEach((v) => v && v.length >= 6 && out.add(v));
    s.hvac.forEach((u) => u.sn.length >= 6 && out.add(u.sn));
    s.rooms.forEach((r) => r.equip?.forEach((e) => e.sn.length >= 6 && out.add(e.sn)));
  }
  Object.values(real.LEASES).forEach((l) => l.landlord.length >= 6 && out.add(l.landlord));
  return [...out];
}

async function leaked(request: APIRequestContext, url: string) {
  const all = needles();
  const found: string[] = [];
  for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
    const body = await (await request.get(url, { headers })).text();
    found.push(...all.filter((n) => body.includes(n)));
  }
  return found.length;
}

async function unlock(page: Page, password = PASSWORD) {
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Open Salon Details" }).click();
}

test.describe("Salon Details behind the shared password", () => {
  test.skip(!available, "Private dataset or key not present in this environment");

  test("signed out: only the password prompt, and no salon data in any response", async ({ page, request }) => {
    await page.goto("/salon");
    await expect(page.getByTestId("salon-unlock")).toBeVisible();
    await expect(page.getByTestId("salon-details")).toHaveCount(0);
    for (const url of ["/salon", "/salon/details", `/salon?salon=${codes[0]}&tab=lease`, `/salon?salon=${codes[1]}&tab=hvac`]) {
      expect(await leaked(request, url), url).toBe(0);
    }
  });

  test("a wrong password is refused and reveals nothing", async ({ page }) => {
    await page.goto("/salon");
    await unlock(page, "not-the-password");
    await expect(page.getByTestId("salon-unlock").getByRole("alert")).toHaveText("That password is not correct.");
    await expect(page).toHaveURL(/unlock=failed/);
    await expect(page.getByTestId("salon-details")).toHaveCount(0);
    expect((await page.context().cookies()).some((c) => c.name === "salon_access")).toBe(false);
  });

  test("the right password opens Marissa's data, with all discrepancies, and stays open", async ({ page }) => {
    await page.goto(`/salon?salon=PORTFOLIO&tab=allgaps`);
    await unlock(page);
    await expect(page.getByTestId("salon-details")).toBeVisible();
    await expect(page.getByTestId("salon-details")).not.toHaveAttribute("data-sample", "true");
    await expect(page.locator(".pend-box")).toHaveCount(real.HUB.discrepancies.length);
    await expect(page.locator("#salonList [data-salon]")).toHaveCount(codes.length);

    const cookie = (await page.context().cookies()).find((c) => c.name === "salon_access")!;
    expect(cookie).toMatchObject({ httpOnly: true, path: "/salon", sameSite: "Lax" });

    await page.goto(`/salon?salon=${codes[2]}&tab=plan`);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(real.SALONS[codes[2]].name);
    await page.reload();
    await expect(page.getByTestId("salon-details")).toBeVisible();
  });

  test("the unlock form refuses other sites and never sets access on a wrong password", async ({ request }) => {
    const foreign = await request.post("/salon/unlock", { form: { password: PASSWORD, next: "/salon" }, headers: { Origin: "https://evil.example" }, maxRedirects: 0 });
    expect(foreign.status()).toBe(403);
    expect(foreign.headers()["set-cookie"]).toBeUndefined();
    const wrong = await request.post("/salon/unlock", { form: { password: "nope", next: "https://evil.example" }, maxRedirects: 0 });
    expect(wrong.status()).toBe(303);
    expect(wrong.headers()["location"]).toMatch(/\/salon\?unlock=failed$/);
    expect(wrong.headers()["set-cookie"]).toBeUndefined();
  });

  test("other Hub pages are unaffected and need no password", async ({ page }) => {
    for (const p of ["/", "/l10", "/business-plan", "/financials", "/leases", "/org-chart"]) {
      const res = await page.goto(p);
      expect(res?.status(), p).toBe(200);
      await expect(page.getByTestId("salon-unlock")).toHaveCount(0);
    }
  });

  test("phones: the prompt fits and unlocking works @mobile", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Phone layout only");
    await page.goto("/salon");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await unlock(page);
    await expect(page.getByLabel("Salon", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
