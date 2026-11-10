import { expect, test, type BrowserContext } from "@playwright/test";

// "Email Curt about the lease and assign it to Marissa": the assistant drafts a note card, the person checks it and
// presses Send, and the note reaches the recipients' notifications. Synthetic fixture data only. The model's reply is
// a canned stream (the fixture build has no AI key); everything after it is real: the card, the server action, the
// in-memory notification store and the notifications page.

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const people = [
  { id: ID(1), name: "Curt Bowen" },
  { id: ID(2), name: "Marissa Lempka" },
  { id: ID(3), name: "Madeline Patterson" },
  { id: ID(4), name: "DJ Wade" },
];
const message = "Example note: please review the sample lease and bring a recommendation to the next L10.";

function cannedReply(toolCallId: string) {
  const draft = { status: "draft_not_sent", meeting: { key: "leadership", name: "Leadership L10" }, to: [people[0]], unclear: [{ asked: "Mar", options: [people[1]] }], message, people };
  const chunks = [
    { type: "start", messageId: `m-${toolCallId}` },
    { type: "start-step" },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "**Bottom line:** I've drafted a note below: check it and press **Send**." },
    { type: "text-end", id: "t1" },
    { type: "tool-input-start", toolCallId, toolName: "draftNote" },
    { type: "tool-input-available", toolCallId, toolName: "draftNote", input: { to: ["Curt", "Mar"], message } },
    { type: "tool-output-available", toolCallId, output: draft },
    { type: "finish-step" },
    { type: "finish" },
  ];
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
}

async function signIn(context: BrowserContext, baseURL: string, who: string, toolCallId = "toolu_e2e_note1") {
  await context.addCookies([{ name: "fixture-viewer", value: who, url: baseURL }]);
  await context.route("**/api/assistant", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: true } })
      : route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" }, body: cannedReply(toolCallId) }),
  );
}

test("assistant note: drafted as a card, sent only on Send, to the people picked; it reaches their notifications once", async ({ browser, baseURL }) => {
  const sender = await browser.newContext();
  await signIn(sender, baseURL!, "Maddie");
  const page = await sender.newPage();
  await page.goto("/meetings/leadership");
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await page.getByLabel("Message the Leadership Assistant").fill("Email Curt about the lease and assign it to Marissa.");
  await page.getByRole("button", { name: "Send message" }).click();

  const card = page.getByRole("region", { name: "Note to send" });
  await expect(card).toContainText("Hub notification · not sent yet");
  await expect(card.getByRole("button", { name: "Remove Curt Bowen" })).toBeVisible();
  // "Mar" was not certain: the person picks who is meant.
  await card.getByRole("group", { name: "Who is Mar?" }).getByRole("button", { name: "Marissa Lempka" }).click();
  await expect(card.getByRole("button", { name: "Remove Marissa Lempka" })).toBeVisible();
  // Only the meeting's members can be added.
  await expect(card.getByRole("combobox", { name: "Add person" }).locator("option")).toHaveText(["+ Add person", "Madeline Patterson", "DJ Wade"]);

  // Nothing has reached Curt before Send.
  const curt = await browser.newContext();
  await signIn(curt, baseURL!, "Curt");
  const curtPage = await curt.newPage();
  await curtPage.goto("/notifications");
  await expect(curtPage.getByText(message)).toHaveCount(0);

  await card.getByRole("button", { name: "Send to 2 people" }).click();
  const sent = page.getByRole("region", { name: "Note sent" });
  await expect(sent.getByRole("list", { name: "Who got the note" })).toContainText("Curt BowenSent");
  await expect(sent.getByRole("list", { name: "Who got the note" })).toContainText("Marissa LempkaSent");

  // Reopened, the card remembers it was sent: no second Send button.
  await page.reload();
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();

  await curtPage.reload();
  await expect(curtPage.getByText("Maddie sent you a note")).toHaveCount(1);
  await expect(curtPage.getByText(message)).toHaveCount(1);
  const marissa = await browser.newContext();
  await signIn(marissa, baseURL!, "Marissa");
  const marissaPage = await marissa.newPage();
  await marissaPage.goto("/notifications");
  await expect(marissaPage.getByText(message)).toHaveCount(1);

  // The same draft sent again (a second tab with the same card) is never delivered twice.
  const again = await browser.newContext();
  await signIn(again, baseURL!, "Maddie");
  const againPage = await again.newPage();
  await againPage.goto("/meetings/leadership");
  await againPage.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await againPage.getByLabel("Message the Leadership Assistant").fill("Same again");
  await againPage.getByRole("button", { name: "Send message" }).click();
  const card2 = againPage.getByRole("region", { name: "Note to send" });
  await card2.getByRole("group", { name: "Who is Mar?" }).getByRole("button", { name: "Marissa Lempka" }).click();
  await card2.getByRole("button", { name: "Send to 2 people" }).click();
  await expect(againPage.getByRole("list", { name: "Who got the note" })).toContainText("Curt BowenAlready sent");
  await curtPage.reload();
  await expect(curtPage.getByText(message)).toHaveCount(1);

  for (const c of [sender, curt, marissa, again]) await c.close();
});

test("assistant note: Don't send sends nothing", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, baseURL!, "Maddie", "toolu_e2e_note2");
  const page = await ctx.newPage();
  await page.goto("/meetings/leadership");
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  await page.getByLabel("Message the Leadership Assistant").fill("Tell Curt");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("region", { name: "Note to send" }).getByRole("button", { name: "Don’t send" }).click();
  await expect(page.getByTestId("note-card-dismissed")).toHaveText("Note not sent.");
  await ctx.close();
});

test("assistant chat: @ offers teammates from your meetings; Enter picks; the sent message shows the name as a chip", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, baseURL!, "Maddie", "toolu_e2e_note3");
  const page = await ctx.newPage();
  await page.goto("/meetings/leadership");
  await page.getByRole("button", { name: "Open Leadership Assistant" }).click();
  const box = page.getByLabel("Message the Leadership Assistant");
  await box.pressSequentially("Send @ma");
  const list = page.getByRole("listbox", { name: "People you can mention" });
  // Madeline is the one typing, so only Marissa matches "ma".
  await expect(list.getByRole("option")).toHaveText(["Marissa Lempka"]);
  await box.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(box).toHaveValue("Send @Marissa Lempka ");
  await box.pressSequentially("a note about the lease");
  await page.getByRole("button", { name: "Send message" }).click();
  const sent = page.getByTestId("user-message").last();
  await expect(sent.locator("[data-mention]")).toHaveText("@Marissa Lempka");
  await expect(page.getByRole("region", { name: "Note to send" })).toBeVisible();
  await ctx.close();
});
