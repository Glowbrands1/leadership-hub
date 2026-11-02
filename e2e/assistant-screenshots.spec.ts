import { test, type Page } from "@playwright/test";
import { mockAssistantApi, startMockAssistant, type MockAssistant } from "./assistant-mock";

// Design-review captures: `E2E_ASSISTANT_SHOTS=1 npx playwright test assistant-screenshots`.
test.skip(!process.env.E2E_ASSISTANT_SHOTS, "set E2E_ASSISTANT_SHOTS=1 to capture");

let mock: MockAssistant;
test.beforeAll(async () => {
  mock = await startMockAssistant();
});
test.afterAll(async () => {
  await mock.close();
});

const ROUTES: [string, string][] = [
  ["home", "/"],
  ["l10", "/l10"],
  ["business-plan", "/business-plan"],
  ["org-chart", "/org-chart"],
  ["salon", "/salon?location=overland-park"],
  ["leases", "/leases"],
  ["financials", "/financials"],
];

const SIZES = [
  { name: "1280", width: 1280, height: 860 },
  { name: "390", width: 390, height: 844 },
];

const dir = (size: string) => `screenshots/assistant/${size}`;

async function open(page: Page) {
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await page.getByRole("dialog", { name: "Leadership Assistant" }).waitFor();
  await page.waitForTimeout(300);
}

for (const size of SIZES) {
  test.describe(`${size.name}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    test.beforeEach(async ({ page }) => mockAssistantApi(page, mock));

    for (const [name, path] of ROUTES) {
      test(`bubble closed and open: ${name}`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${dir(size.name)}/${name}-closed.png` });
        await open(page);
        await page.screenshot({ path: `${dir(size.name)}/${name}-open.png` });
      });
    }

    test("thinking block open mid-stream", async ({ page }) => {
      await page.goto("/leases");
      await open(page);
      await page.getByRole("button", { name: "Which leases have notice dates in the next 60 days?" }).click();
      await page.getByTestId("thinking-block").and(page.locator('[data-open="true"]')).waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir(size.name)}/thinking-open.png` });
    });

    test("answer with report + web citations", async ({ page }) => {
      await page.goto("/leases");
      await open(page);
      await page.getByRole("button", { name: "Which leases have notice dates in the next 60 days?" }).click();
      await page.getByTestId("citations").getByRole("link", { name: /example\.com/ }).waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir(size.name)}/answer-citations.png` });
    });

    test("artifact pane", async ({ page }) => {
      await page.goto("/leases");
      await open(page);
      await page.getByRole("textbox", { name: "Message the Leadership Assistant" }).fill("Draft the renewal plan document");
      await page.getByRole("button", { name: "Send message" }).click();
      await page.getByRole("button", { name: "Open as document" }).click();
      await page.getByTestId("artifact-pane").waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir(size.name)}/artifact-pane.png` });
    });

    test("attachment chips", async ({ page }) => {
      await page.goto("/");
      await open(page);
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
      for (const f of [
        { name: "floorplan-overland-park.png", mimeType: "image/png", buffer: png },
        { name: "lease-summary.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") },
      ]) {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Attach images or PDFs" }).click()]);
        await chooser.setFiles(f);
      }
      await page.getByTestId("attachment-chip").nth(1).waitFor();
      await page.screenshot({ path: `${dir(size.name)}/attachment-chips.png` });
    });
  });
}
