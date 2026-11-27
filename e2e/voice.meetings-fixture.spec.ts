import { expect, test, type Page, type Route } from "@playwright/test";

// Voice input in the Leadership Assistant's chat box, on a Meetings page, with /api/voice stubbed (no speech provider,
// no key) and Chromium's fake microphone. Synthetic fixture data and invented text only.
//   npm run build:meetings-fixture && npm run test:e2e:voice
// or against `MEETINGS_DATA_SOURCE=fixture next dev` with E2E_MEETINGS_BASE_URL=http://localhost:3000.
// Screenshots go to VOICE_SHOTS_DIR (default screenshots/voice, git-ignored).

const SHOTS = process.env.VOICE_SHOTS_DIR ?? "screenshots/voice";
const USER_KEY = "e2e-voice-user-0001";
const MESSAGES = {
  micBlocked: "Your microphone is blocked. Allow it in your browser or phone settings, or type your message.",
  nothingHeard: "I did not hear anything. Check your microphone and try again.",
  tooLong: "That recording was too long. Keep it under 60 seconds.",
  badAudio: "I could not use that recording. Try again, or type your message.",
  personDay: "You have used today's voice limit. Type your message instead.",
  perMinute: "Try again in 12 seconds.",
  companyDay: "Voice is paused for today. Type your message instead.",
  busy: "Voice is busy. Try again in a few seconds, or type your message.",
  timeout: "Voice took too long. Your recording was not saved. Try again, or type your message.",
  notAvailable: "Voice is not available right now. Please type your message.",
};
const TRANSCRIPT = "What are the open to-dos for the sample team this week?";

type VoiceStub = { enabled: boolean; post?: (route: Route) => Promise<void> | void };

async function setUp(page: Page, voice: VoiceStub | null, opts: { consent?: boolean; blockMic?: boolean } = {}) {
  await page.context().addCookies([{ name: "fixture-viewer", value: "manager", url: test.info().project.use.baseURL! }]);
  await page.route("**/api/assistant", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: true } })
      : route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
          body: [{ type: "start" }, { type: "start-step" }, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Sample answer." }, { type: "text-end", id: "t" }, { type: "finish-step" }, { type: "finish" }]
            .map((c) => `data: ${JSON.stringify(c)}\n\n`)
            .join("") + "data: [DONE]\n\n",
        }),
  );
  if (voice) {
    await page.route("**/api/voice", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: voice.enabled ? { enabled: true, userKey: USER_KEY } : { enabled: false }, headers: { "cache-control": "no-store" } });
      if (voice.post) return voice.post(route);
      return route.fulfill({ json: { text: TRANSCRIPT } });
    });
  }
  await page.addInitScript(
    ({ key, consent, blockMic }) => {
      if (consent) window.localStorage.setItem(`leadership-hub:voice-consent:${key}`, "ok");
      if (blockMic) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    },
    { key: USER_KEY, consent: opts.consent ?? true, blockMic: opts.blockMic ?? false },
  );
}

async function openAssistant(page: Page, path = "/meetings/stc-dm") {
  await page.goto(path);
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "Leadership Assistant" });
  await dialog.waitFor();
  return dialog;
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const micButton = (page: Page) => page.getByRole("button", { name: "Record a voice message" });

test("idle mic on a Meetings page, between the paperclip and Deep think, with the hint line", async ({ page }) => {
  await setUp(page, { enabled: true });
  const dialog = await openAssistant(page);
  await expect(micButton(page)).toBeVisible();
  await expect(dialog.getByText("Voice sends your recording to AssemblyAI to make text.")).toBeVisible();
  const order = await dialog.locator("button, [role=switch]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.textContent?.trim()));
  const clip = order.indexOf("Attach images or PDFs");
  expect(order[clip + 1]).toBe("Record a voice message");
  expect(order[clip + 2]).toBe("Deep think");
  await shot(page, "01-mic-idle");
  await page.screenshot({ path: `${SHOTS}/09-mic-on-meetings-page-full.png`, fullPage: true });
});

test("first use: the notice, then recording with a timer, the 50 s warning, transcribing and the text in the box", async ({ page }) => {
  let release: () => void = () => {};
  const released = new Promise<void>((r) => (release = r));
  let sent: Buffer | null = null;
  await setUp(
    page,
    {
      enabled: true,
      post: async (route) => {
        sent = route.request().postDataBuffer();
        await released;
        await route.fulfill({ json: { text: TRANSCRIPT } });
      },
    },
    { consent: false },
  );
  await page.clock.install();
  const dialog = await openAssistant(page);
  await dialog.getByLabel("Message the Leadership Assistant").fill("Quick question:");
  await micButton(page).click();
  const notice = dialog.getByRole("dialog");
  await expect(notice).toContainText("Voice turns your speech into text using AssemblyAI, a speech service.");
  await shot(page, "02-first-use-notice");
  await notice.getByRole("button", { name: "OK, use voice" }).click();
  await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
  await page.clock.runFor(7_000);
  await expect(dialog.getByTestId("voice-timer")).toContainText("Recording 0:07 of 1:00");
  await shot(page, "03-recording-timer");
  await page.clock.runFor(44_000);
  await expect(dialog.getByTestId("voice-warning")).toContainText("seconds left");
  await shot(page, "04-warning-50s");
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(dialog.getByText("Turning your recording into text…")).toBeVisible();
  await shot(page, "05-transcribing");
  release();
  await expect(dialog.getByLabel("Message the Leadership Assistant")).toHaveValue(`Quick question: ${TRANSCRIPT}`);
  await expect(dialog.getByLabel("Message the Leadership Assistant")).toBeFocused();
  expect(sent!.byteLength).toBeGreaterThan(1024);
  expect(sent!.toString("latin1")).toContain('name="seconds"');
  await shot(page, "06-text-in-box");

  // Send is unchanged: the same fields as a typed message, and the words as they are in the box.
  const request = page.waitForRequest((r) => r.url().endsWith("/api/assistant") && r.method() === "POST");
  await page.getByRole("button", { name: "Send message" }).click();
  const body = (await request).postDataJSON() as Record<string, unknown> & { messages: { parts: { type: string; text?: string }[] }[] };
  const allowed = ["deep", "id", "location", "messageId", "messages", "metadata", "pathname", "sessionId", "tools", "trigger"];
  expect(Object.keys(body).filter((k) => !allowed.includes(k))).toEqual([]);
  expect(Object.keys(body).some((k) => /voice|audio|transcri/i.test(k))).toBe(false);
  expect(body.messages.at(-1)!.parts.find((p) => p.type === "text")!.text).toBe(`Quick question: ${TRANSCRIPT}`);
});

const ERRORS: [string, number, string, Record<string, string>?][] = [
  ["nothing-heard", 422, MESSAGES.nothingHeard],
  ["too-long", 413, MESSAGES.tooLong],
  ["bad-audio", 415, MESSAGES.badAudio],
  ["person-day-limit", 429, MESSAGES.personDay, { "retry-after": "3600" }],
  ["per-minute-limit", 429, MESSAGES.perMinute, { "retry-after": "12" }],
  ["company-limit", 429, MESSAGES.companyDay, { "retry-after": "3600" }],
  ["busy", 503, MESSAGES.busy],
  ["timeout", 504, MESSAGES.timeout],
  ["not-available", 503, MESSAGES.notAvailable],
];

for (const [name, status, message, headers] of ERRORS) {
  test(`error: ${name} shows its sentence and keeps the typed text`, async ({ page }) => {
    await setUp(page, { enabled: true, post: (route) => route.fulfill({ status, json: { error: message, code: name }, headers }) });
    const dialog = await openAssistant(page);
    const box = dialog.getByLabel("Message the Leadership Assistant");
    await box.fill("Typed before the mic");
    await micButton(page).click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(message);
    await expect(box).toHaveValue("Typed before the mic");
    await shot(page, `07-error-${name}`);
  });
}

test("error: mic blocked", async ({ page }) => {
  await setUp(page, { enabled: true }, { blockMic: true });
  const dialog = await openAssistant(page);
  await dialog.getByLabel("Message the Leadership Assistant").fill("Typed before the mic");
  await micButton(page).click();
  await expect(dialog.getByRole("alert")).toHaveText(MESSAGES.micBlocked);
  await expect(dialog.getByLabel("Message the Leadership Assistant")).toHaveValue("Typed before the mic");
  await shot(page, "07-error-mic-blocked");
});

test("phone, 390 px wide", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setUp(page, { enabled: true });
  await openAssistant(page);
  await expect(micButton(page)).toBeVisible();
  const box = await micButton(page).boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await shot(page, "08-phone-390");
});

test("switch on, but this person's email is not on the pilot list: no mic (stubbed answer)", async ({ page }) => {
  await setUp(page, { enabled: false });
  const dialog = await openAssistant(page);
  await expect(dialog.getByRole("button", { name: "Attach images or PDFs" })).toBeVisible();
  await expect(micButton(page)).toHaveCount(0);
  await expect(dialog.getByText("Voice sends your recording")).toHaveCount(0);
  await shot(page, "10-not-on-pilot-list");
});

test("switch off (the real route, not stubbed): GET answers enabled false and nothing changes", async ({ page }) => {
  await setUp(page, null);
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/voice") && r.request().method() === "GET");
  const dialog = await openAssistant(page);
  const res = await answer;
  expect(await res.json()).toEqual({ enabled: false });
  expect(res.headers()["cache-control"]).toContain("no-store");
  await expect(dialog.getByRole("button", { name: "Attach images or PDFs" })).toBeVisible();
  await expect(dialog.getByRole("switch", { name: "Deep think" })).toBeVisible();
  await expect(micButton(page)).toHaveCount(0);
  await shot(page, "11-switch-off");
  // The real POST refuses too.
  const post = await page.request.post("/api/voice", { headers: { origin: new URL(page.url()).origin }, multipart: { seconds: "2" } });
  expect(post.status()).toBe(404);
  expect(await post.json()).toEqual({ error: MESSAGES.notAvailable, code: "not_available" });
});
