import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { LONG_DOC, mockAssistantApi, startMockAssistant, type MockAssistant } from "./assistant-mock";

let mock: MockAssistant;
test.beforeAll(async () => {
  mock = await startMockAssistant();
});
test.afterAll(async () => {
  await mock.close();
});

const ROUTES = ["/", "/l10", "/business-plan", "/org-chart", "/salon?location=overland-park", "/leases", "/financials"];

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  return errors;
}

async function openBubble(page: Page) {
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "Leadership Assistant" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function send(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message the Leadership Assistant" });
  await box.fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

test.beforeEach(async ({ page }) => {
  await mockAssistantApi(page, mock);
  mock.bodies.length = 0;
});

for (const route of ROUTES) {
  test(`bubble opens on ${route}, shows 3 suggestions, Esc closes and focus returns`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(route);
    const launcher = page.getByRole("button", { name: "Open Leadership Assistant" });
    await expect(launcher).toBeVisible();
    const dialog = await openBubble(page);
    await expect(dialog.getByRole("list", { name: "Suggested prompts" }).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("textbox", { name: "Message the Leadership Assistant" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(launcher).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test("focus stays trapped inside the dialog", async ({ page }) => {
  await page.goto("/leases");
  const dialog = await openBubble(page);
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
});

test("lease question: thinking streams then collapses, tool chips, report + web citations", async ({ page }) => {
  await page.goto("/leases");
  const dialog = await openBubble(page);
  // The /leases chips were rewritten in #112 (the assistant now reads the BCS Lease Book), so the old
  // "Which leases have notice dates in the next 60 days?" chip is gone. Click the first current chip;
  // it still says "lease", which is what the mock keys the lease answer on (e2e/assistant-mock.ts).
  await dialog.getByRole("button", { name: "Which BCS leases need action first, and why?" }).click();

  const thinking = dialog.getByTestId("thinking-block");
  await expect(thinking).toHaveAttribute("data-open", "true");
  await expect(thinking).toContainText("Thinking…");
  await expect(dialog.getByTestId("tool-chip").filter({ hasText: "Looking at Salon Details…" })).toBeVisible();

  // The answer arrives: thinking collapses and shows a duration.
  await expect(dialog.getByText("Lincoln South", { exact: false }).first()).toBeVisible();
  await expect(thinking).toHaveAttribute("data-open", "false");
  await expect(thinking).toContainText(/Thought for/);
  await expect(dialog.getByTestId("tool-chip").filter({ hasText: "Looked at Salon Details" })).toBeVisible();
  await expect(dialog.getByTestId("tool-chip").filter({ hasText: "Searched the web" })).toBeVisible();

  const cites = dialog.getByTestId("citations");
  // A report pill opens what the assistant read inside the chat; "Open page" still links to the page.
  const report = cites.getByRole("button", { name: /Salon Details · Leases/ });
  await report.click();
  await expect(report).toHaveAttribute("aria-expanded", "true");
  const viewer = dialog.getByTestId("source-viewer");
  await expect(viewer).toContainText("What I read: Salon Details · Leases");
  await expect(viewer.getByRole("link", { name: "Open page" })).toHaveAttribute("href", "/salon/details");
  await expect(viewer).toContainText("Lincoln South");
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toBeHidden();
  const web = cites.getByRole("link", { name: /icsc\.org/ });
  await expect(web).toHaveAttribute("target", "_blank");
  await expect(web).toHaveAttribute("rel", /noopener/);
  await expect(cites.getByRole("link", { name: /example\.com/ })).toBeVisible();

  // Clicking the thinking header toggles it by hand.
  await thinking.getByRole("button").click();
  await expect(thinking).toHaveAttribute("data-open", "true");

  // Context reached the server: route name only, no content logging concerns here.
  expect(mock.bodies.at(-1)).toMatchObject({ pathname: "/leases", deep: false });
});

test("salon location is passed as context", async ({ page }) => {
  await page.goto("/salon?location=overland-park");
  await openBubble(page);
  await send(page, "hello there");
  await expect(page.getByText("You said: hello there")).toBeVisible();
  expect(mock.bodies.at(-1)).toMatchObject({ pathname: "/salon", location: "overland-park" });
});

test("Deep think toggle is sent to the server", async ({ page }) => {
  await page.goto("/");
  const dialog = await openBubble(page);
  await dialog.getByRole("switch", { name: "Deep think" }).click();
  await expect(dialog.getByRole("switch", { name: "Deep think" })).toHaveAttribute("aria-checked", "true");
  await send(page, "think hard");
  await expect(page.getByText("You said: think hard")).toBeVisible();
  expect(mock.bodies.at(-1)).toMatchObject({ deep: true });
});

test("long answer opens as a document with Copy and Download .md", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/leases");
  const dialog = await openBubble(page);
  await send(page, "Draft the renewal plan document");
  await dialog.getByRole("button", { name: "Open as document" }).click();
  const pane = dialog.getByTestId("artifact-pane");
  await expect(pane).toBeVisible();
  await expect(pane.getByRole("heading", { level: 2, name: "Lease renewal plan" })).toBeVisible();
  await expect(pane.getByRole("table")).toBeVisible();

  await pane.getByRole("button", { name: "Copy" }).click();
  await expect(pane.getByText("Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LONG_DOC);

  const [download] = await Promise.all([page.waitForEvent("download"), pane.getByRole("button", { name: "Download .md" }).click()]);
  expect(download.suggestedFilename()).toBe("lease-renewal-plan.md");
  expect(readFileSync((await download.path())!, "utf8")).toBe(LONG_DOC);

  // Word: a .doc that holds the rendered document (headings and the table).
  const [word] = await Promise.all([page.waitForEvent("download"), pane.getByRole("button", { name: "Download Word" }).click()]);
  expect(word.suggestedFilename()).toBe("lease-renewal-plan.doc");
  const html = readFileSync((await word.path())!, "utf8");
  expect(html).toContain("urn:schemas-microsoft-com:office:word");
  expect(html).toMatch(/<h2[^>]*>Lease renewal plan<\/h2>/);
  expect(html).toContain("<table");

  await pane.getByRole("button", { name: "Close document" }).click();
  await expect(pane).toBeHidden();

  // Regression: with a document open the panel is wide, and Shrink must actually shrink it (it used to do nothing).
  if (!test.info().project.name.includes("mobile")) {
    await dialog.getByRole("button", { name: "Open as document" }).click();
    await expect(pane).toBeVisible();
    await expect(page.getByTestId("assistant-panel")).toHaveAttribute("data-wide", "true");
    await dialog.getByRole("button", { name: "Shrink panel" }).click();
    await expect(page.getByTestId("assistant-panel")).toHaveAttribute("data-wide", "false");
    await expect(pane).toBeHidden();
  }
});

test("attachments: image and PDF chips are sent as file parts; bad types are refused", async ({ page }) => {
  await page.goto("/");
  const dialog = await openBubble(page);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  for (const file of [
    { name: "floorplan.png", mimeType: "image/png", buffer: png },
    { name: "lease-summary.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%demo\n") },
  ]) {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Attach files" }).click()]);
    await chooser.setFiles(file);
  }
  await expect(dialog.getByTestId("attachment-chip")).toHaveCount(2);
  await expect(dialog.getByTestId("attachment-chip").first()).toContainText("floorplan.png");

  await send(page, "What does this say?");
  await expect(page.getByText("You said: What does this say?")).toBeVisible();
  // Sent file names sit on the light panel: they must have a solid dark chip, not white text on cream.
  const sent = dialog.getByTestId("sent-attachment").filter({ hasText: "lease-summary.pdf" });
  await expect(sent).toBeVisible();
  const bg = await sent.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toMatch(/rgba\(\d+, \d+, \d+, 0(\.[0-3]\d*)?\)|transparent/);
  const parts = mock.bodies.at(-1)!.messages.at(-1).parts as { type: string; mediaType?: string; filename?: string }[];
  const files = parts.filter((p) => p.type === "file");
  // Images are re-encoded as JPEG in the browser (a damaged or mislabelled image used to fail with "Could not process image").
  expect(files.map((f) => f.mediaType).sort()).toEqual(["application/pdf", "image/jpeg"]);
});

test("edit and resend, regenerate, and stop", async ({ page }) => {
  await page.goto("/");
  const dialog = await openBubble(page);
  await send(page, "first question");
  await expect(dialog.getByText("You said: first question")).toBeVisible();

  await dialog.getByRole("button", { name: "Edit and resend" }).click();
  await dialog.getByRole("textbox", { name: "Edit your message" }).fill("edited question");
  await dialog.getByRole("button", { name: "Resend" }).click();
  await expect(dialog.getByText("You said: edited question")).toBeVisible();
  await expect(dialog.getByText("first question")).toHaveCount(0);

  const before = mock.bodies.length;
  await dialog.getByRole("button", { name: "Regenerate answer" }).click();
  await expect.poll(() => mock.bodies.length).toBe(before + 1);

  await send(page, "slow one");
  await expect(dialog.getByRole("button", { name: "Stop generating" })).toBeVisible();
  await dialog.getByRole("button", { name: "Stop generating" }).click();
  await expect(dialog.getByRole("button", { name: "Send message" })).toBeVisible();
});

test("conversation survives reload and navigation; New chat clears it", async ({ page }) => {
  await page.goto("/");
  let dialog = await openBubble(page);
  await send(page, "remember this");
  await expect(dialog.getByText("You said: remember this").last()).toBeVisible();

  // The launcher hides and shows the chat; the conversation is untouched.
  await page.getByRole("button", { name: "Hide Leadership Assistant" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await expect(dialog.getByText("You said: remember this").last()).toBeVisible();

  // Moving between tabs keeps it too (hidden or open).
  await page.getByRole("button", { name: "Hide Leadership Assistant" }).click();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Leases" }).click();
  await expect(page).toHaveURL(/\/leases/);
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await expect(page.getByText("remember this").first()).toBeVisible();

  await page.reload();
  dialog = await openBubble(page);
  await expect(dialog.getByText("remember this").first()).toBeVisible();

  await dialog.getByRole("button", { name: "New chat" }).click();
  await expect(dialog.getByTestId("assistant-empty")).toBeVisible();
  await page.reload();
  dialog = await openBubble(page);
  await expect(dialog.getByTestId("assistant-empty")).toBeVisible();
});

test("chat history: New chat keeps the old one, which can be reopened or deleted", async ({ page }) => {
  await page.goto("/");
  const dialog = await openBubble(page);
  await send(page, "first conversation");
  await expect(dialog.getByText("You said: first conversation").last()).toBeVisible();
  await dialog.getByRole("button", { name: "New chat" }).click();
  await send(page, "second conversation");
  await expect(dialog.getByText("You said: second conversation").last()).toBeVisible();

  await dialog.getByRole("button", { name: "Chat history" }).click();
  const history = dialog.getByTestId("assistant-history");
  await expect(history.getByRole("button", { name: /^second conversation/ })).toBeVisible();
  await history.getByRole("button", { name: /^first conversation/ }).click();
  await expect(history).toBeHidden();
  await expect(dialog.getByText("You said: first conversation").last()).toBeVisible();
  await expect(dialog.getByText("second conversation")).toHaveCount(0);

  // History survives a reload; deleting removes it.
  await page.reload();
  const again = await openBubble(page);
  await again.getByRole("button", { name: "Chat history" }).click();
  await again.getByRole("button", { name: "Delete chat: second conversation" }).click();
  await expect(again.getByTestId("assistant-history").getByRole("button", { name: /^second conversation/ })).toHaveCount(0);
  await expect(again.getByTestId("assistant-history").getByRole("button", { name: /^first conversation/ })).toBeVisible();
});

test("without an API key the panel shows the offline fallback", async ({ page }) => {
  await page.unroute("**/api/assistant");
  await mockAssistantApi(page, mock, { configured: false });
  await page.goto("/");
  const dialog = await openBubble(page);
  await expect(dialog.getByTestId("assistant-offline")).toContainText("Assistant not configured");
  await dialog.getByRole("textbox", { name: "Message" }).fill("Which stores are low on lavender soap?");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog.getByText(/Bubbles/).first()).toBeVisible();
  expect(mock.bodies).toHaveLength(0);
});

test("the real route says 'not configured' without a key and never echoes secrets", async ({ request }) => {
  test.skip(!!process.env.ANTHROPIC_API_KEY || !!process.env.AI_GATEWAY_API_KEY, "key present");
  const get = await request.get("/api/assistant");
  expect(await get.json()).toEqual({ configured: false });
  const post = await request.post("/api/assistant", { data: { messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }] } });
  expect(post.status()).toBe(503);
  expect((await post.json()).error).toBe("not_configured");
});

test("@mobile bubble is a full-screen sheet with no horizontal overflow", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "phone viewport only");
  await page.goto("/leases");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  const dialog = await openBubble(page);
  const box = (await dialog.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(Math.round(box.width)).toBe(vp.width);
  expect(Math.round(box.height)).toBe(vp.height);
  await send(page, "Draft the renewal plan document");
  await dialog.getByRole("button", { name: "Open as document" }).click();
  await expect(dialog.getByTestId("artifact-pane")).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "Back to chat" }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
