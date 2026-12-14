import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Salon Details as it will be published with Marissa's data: the encrypted copy
 * (SALON_DATA_SOURCE=encrypted) behind the shared password. The server runs with
 * a test password (E2E_SALON_PASSWORD), never the real one.
 *   npm run build:salon-v2 && npm run test:e2e:locked
 */
const PASSWORD = process.env.E2E_SALON_PASSWORD ?? "e2e-only-test-passphrase";
const DATASET = path.join(process.cwd(), "data/private/salon-details.json");
const available = existsSync(DATASET);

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

// Every way Next.js fetches a page or its data: the page itself, client navigation
// (RSC), prefetch, navigation with router state, and a form-action style POST.
const DATA_REQUESTS: { method: "GET" | "POST" | "HEAD"; headers: Record<string, string>; query?: string }[] = [
  { method: "GET", headers: {} },
  { method: "GET", headers: { RSC: "1" } },
  { method: "GET", headers: { RSC: "1", "Next-Router-Prefetch": "1" } },
  { method: "GET", headers: { RSC: "1", "Next-Router-State-Tree": encodeURIComponent(JSON.stringify(["", { children: ["salon", {}] }, null, null, true])) } },
  { method: "GET", headers: { RSC: "1" }, query: "_rsc=e2e" },
  { method: "HEAD", headers: {} },
  { method: "POST", headers: { "Next-Action": "0000000000000000000000000000000000000000", "Content-Type": "text/plain;charset=UTF-8" } },
];

async function leaked(request: APIRequestContext, url: string) {
  const all = needles();
  const found: string[] = [];
  for (const r of DATA_REQUESTS) {
    const target = r.query ? `${url}${url.includes("?") ? "&" : "?"}${r.query}` : url;
    const res = await request.fetch(target, { method: r.method, headers: r.headers, data: r.method === "POST" ? "[]" : undefined, maxRedirects: 0 });
    const body = r.method === "HEAD" ? "" : await res.text();
    found.push(...all.filter((n) => body.includes(n)).map((n) => `${r.method} ${JSON.stringify(r.headers).slice(0, 40)}: ${n.length} chars`));
  }
  return found;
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
    for (const url of ["/salon", "/salon/details", `/salon?salon=${codes[0]}&tab=lease`, `/salon?salon=${codes[1]}&tab=hvac`, "/salon/unlock", "/leases/stc", `/leases/stc?salon=${codes[0]}`]) {
      expect(await leaked(request, url), url).toEqual([]);
    }
  });

  test("the STC Lease Book (Leases) asks for the same password and returns there", async ({ page }) => {
    await page.goto(`/leases/stc?salon=${codes[0]}`);
    await expect(page.getByTestId("salon-unlock")).toBeVisible();
    await expect(page.getByTestId("stc-lease-book")).toHaveCount(0);
    await unlock(page);
    await expect(page).toHaveURL(new RegExp(`/leases/stc\\?salon=${codes[0]}$`));
    await expect(page.getByTestId("stc-lease-file")).toHaveAttribute("data-salon", codes[0]);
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
    // The whole site: the STC Lease Book (/leases/stc) reads the same leases.
    expect(cookie).toMatchObject({ httpOnly: true, path: "/", sameSite: "Lax" });
    await page.goto("/leases/stc");
    await expect(page.getByTestId("stc-lease-book")).toBeVisible();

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

  test("repeated wrong guesses lock that address out, even for the right password", async ({ request }) => {
    const headers = { "X-Real-IP": "203.0.113.77" };
    const post = (password: string) => request.post("/salon/unlock", { form: { password, next: "/salon" }, headers, maxRedirects: 0 });
    for (let i = 0; i < 4; i++) expect((await post(`guess-${i}`)).headers()["location"]).toMatch(/unlock=failed$/);
    expect((await post("guess-4")).headers()["location"]).toMatch(/unlock=locked$/);
    const right = await post(PASSWORD);
    expect(right.headers()["location"]).toMatch(/unlock=locked$/);
    expect(right.headers()["set-cookie"]).toBeUndefined();
    // Other addresses are unaffected.
    const other = await request.post("/salon/unlock", { form: { password: PASSWORD, next: "/salon" }, headers: { "X-Real-IP": "203.0.113.78" }, maxRedirects: 0 });
    expect(other.headers()["set-cookie"]).toMatch(/salon_access=/);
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
