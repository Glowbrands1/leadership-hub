import { describe, expect, it } from "vitest";

import { headline, noteHref } from "./logic";
import { isAppBellViewer, isQuietBell, isNoteId, mergeBells, mergedUnread, parseAppBell, splitNoteIds, type AppBell } from "./app-bells";
import type { AppNotification } from "./types";

/**
 * Pau, 11 Dec 2026: "check if sunny and bubble notif go to leadership hub as well especially for tessa especially AI
 * training approval etc and if someone submitted their work ai training", then "i just need it to sync to leadership
 * hub, the notification in sunny bubble and leadership hub so tessa dont have to keep switching apps", "just like how
 * its set up for nora in approving forms", "she gets notified in 1 app and syncs". Then the reviewer, leadership
 * meeting the same day: "I don't want all of the notifications. The only thing that I was requesting was if somebody
 * submitted their AI homework in Ask Sunny, I had to go into Ask Sunny to approve it." On terminations: "I don't think
 * that's necessary for us to have in there. It was mostly just getting the AI training."
 *
 * The names below are invented.
 */
const SUNNY = "https://ask-sunny.test";
const SUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HUB_NOTE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SUBMITTED = "11111111-1111-4111-8111-111111111111";
const APPROVED = "22222222-2222-4222-8222-222222222222";
const HR = "33333333-3333-4333-8333-333333333333";
const BCS = "44444444-4444-4444-8444-444444444444";

function hubNote(over: Partial<AppNotification> = {}): AppNotification {
  return {
    id: HUB_NOTE, kind: "ai_training_submission", meeting_key: "", meeting_name: "AI Training", item_id: `sunny:${SUB}`, excerpt: "Lesson 3: Prompting",
    actor_id: null, actor_name: "Rowan Fielding", count: 1, created_at: "2026-12-11T14:00:01.000Z", updated_at: "2026-12-11T14:00:01.000Z", read_at: null, ...over,
  };
}

const sunnyAnswer = {
  app: "Ask Sunny",
  account: true,
  unread: 3,
  items: [
    { id: SUBMITTED, kind: "ai_training_submission", title: "Rowan Fielding submitted their work", body: "Lesson 3: Prompting", path: "/ai-training/manage?tab=submissions", createdAt: "2026-12-11T14:00:00.000Z", readAt: null, pinned: false },
    { id: APPROVED, kind: "ai_training_review_done", title: "Wren Halloway approved Rowan Fielding's work", body: "Lesson 2: Safe use", path: "/ai-training/manage?tab=submissions", createdAt: "2026-12-11T13:00:00.000Z", readAt: null, pinned: false },
    { id: HR, kind: "form_hr_request", title: "A form is waiting for your approval", body: "Corrective Action", path: "/forms/hr-approval/x", createdAt: "2026-12-10T13:00:00.000Z", readAt: "2026-12-10T14:00:00.000Z", pinned: true },
  ],
};
const bubblesAnswer = {
  app: "Ask Bubbles", account: true, unread: 1,
  items: [{ id: BCS, kind: "ai_training_submission", title: "Juno Marsh submitted their work", body: "Lesson 1: Basics", path: "/ai-training/manage?tab=submissions", createdAt: "2026-12-11T15:00:00.000Z", readAt: null, pinned: false }],
};

const sunny = () => parseAppBell(sunnyAnswer, "sunny", SUNNY) as AppBell;
const bubbles = () => parseAppBell(bubblesAnswer, "bubbles", "https://askbubbles.test") as AppBell;

describe("Ask Sunny's and Ask Bubbles' notes in the Hub's bell", () => {
  it("lists both apps' notes beside the Hub's, newest first, named by app and opening that app's page", () => {
    const { notes } = mergeBells([], [sunny(), bubbles()]);
    // HR's form request is not among them: AI Training only (the reviewer, 11 Dec 2026).
    expect(notes.map((n) => n.id)).toEqual([`bubbles:${BCS}`, `sunny:${SUBMITTED}`, `sunny:${APPROVED}`]);
    const approval = notes.find((n) => n.id === `sunny:${APPROVED}`)!;
    expect(approval).toMatchObject({ kind: "app", meeting_name: "Ask Sunny", excerpt: "Lesson 2: Safe use", source: "sunny" });
    // The AI Training approval in Ask Sunny reaches the Hub's bell, in Ask Sunny's own words.
    expect(headline(approval)).toBe("Wren Halloway approved Rowan Fielding's work");
    // Opens the Hub's own review page, not Ask Sunny's: "I will manage all of that through the leadership hub."
    expect(noteHref(approval)).toBe("/ai-training/manage?tab=submissions");
    expect(noteHref(notes.find((n) => n.id === `bubbles:${BCS}`)!)).toBe("/ai-training/manage?tab=submissions");
  });

  it("only AI Training reaches the Hub: a form request or a termination an app answers is dropped, and not counted", () => {
    const termination = { ...sunnyAnswer.items[0], id: "55555555-5555-4555-8555-555555555555", kind: "woven_termination", title: "Someone was terminated", readAt: null };
    const bell = parseAppBell({ ...sunnyAnswer, unread: 9, items: [...sunnyAnswer.items, termination] }, "sunny", SUNNY)!;
    expect(bell.items.map((i) => i.kind)).toEqual(["ai_training_submission", "ai_training_review_done"]);
    expect(bell.items.some((i) => i.id === HR)).toBe(false);
    expect(bell.unread).toBe(2);
    expect(mergedUnread(0, [], [bell])).toBe(2);
  });

  it("one note per submission: the Hub's own note hides behind the app's, and reading the app's clears both", () => {
    const { notes, hidden } = mergeBells([hubNote()], [sunny()]);
    expect(hidden.map((n) => n.id)).toEqual([HUB_NOTE]);
    expect(notes.some((n) => n.id === HUB_NOTE)).toBe(false);
    expect(notes.find((n) => n.id === `sunny:${SUBMITTED}`)?.also).toEqual([HUB_NOTE]);
    // The count is the Hub's unread (1) less the hidden one, plus Ask Sunny's AI Training unread.
    // 2, not 3: HR's form request in the answer is dropped, so Ask Sunny's unread is its two AI Training notes.
    expect(mergedUnread(1, hidden, [sunny()])).toBe(2);
  });

  it("keeps the Hub's own note when the app has nothing about it (a reviewer not on that app's list)", () => {
    expect(mergeBells([hubNote()], [{ ...sunny(), items: [] }]).hidden).toEqual([]);
    expect(mergeBells([hubNote({ excerpt: "Another lesson" })], [sunny()]).hidden).toEqual([]);
    expect(mergeBells([hubNote({ created_at: "2026-12-11T18:00:00.000Z", updated_at: "2026-12-11T18:00:00.000Z" })], [sunny()]).hidden).toEqual([]);
    expect(mergeBells([hubNote({ item_id: `bubbles:${SUB}` })], [sunny()]).hidden).toEqual([]);
  });

  it("an app that is off, down or where the person has no account adds nothing", () => {
    expect(parseAppBell({ app: "Ask Sunny", account: false, items: [], unread: 0 }, "sunny", SUNNY)).toBeNull();
    expect(parseAppBell(null, "sunny", SUNNY)).toBeNull();
    expect(mergedUnread(2, [], [])).toBe(2);
  });

  it("drops anything unexpected in an answer, and never links off the app", () => {
    const bell = parseAppBell(
      { app: "Ask Sunny", account: true, items: [{ id: "x", title: "t", createdAt: "2026-12-11T00:00:00Z" }, { ...sunnyAnswer.items[0], kind: "ai_training_reviewed", path: "//evil.test/x" }, { ...sunnyAnswer.items[1], kind: "ai_training_submitted", path: "https://evil.test" }] },
      "sunny",
      SUNNY,
    )!;
    expect(bell.items.map((i) => i.path)).toEqual([null, null]);
    expect(mergeBells([], [bell]).notes.every((n) => n.href === `${SUNNY}/`)).toBe(true);
  });

  it("splits ids to mark read: the Hub's own, and each app's", () => {
    expect(splitNoteIds([HUB_NOTE, `sunny:${SUBMITTED}`, `bubbles:${BCS}`, "nonsense", `other:${BCS}`])).toEqual({
      hub: [HUB_NOTE],
      apps: { sunny: [SUBMITTED], bubbles: [BCS] },
    });
    expect([HUB_NOTE, `sunny:${SUBMITTED}`].every(isNoteId)).toBe(true);
    expect(isNoteId(`other:${BCS}`)).toBe(false);
  });

  it("only an AI Training reviewer's bell carries the apps' notes; everyone else's is the Hub's alone", () => {
    expect(isAppBellViewer(["ai_training_editor", "leadership"])).toBe(true);
    expect(isAppBellViewer(["leadership", "hub_admin"])).toBe(false);
    expect(isAppBellViewer(["salon_manager"])).toBe(false);
    expect(isAppBellViewer(null)).toBe(false);
    // A hub admin's bell is mentions and to-dos only, so no app notes; the developer (notes_watch_all) keeps them.
    expect(isAppBellViewer(["ai_training_editor", "hub_admin"])).toBe(false);
    expect(isAppBellViewer(["ai_training_editor", "hub_admin", "notes_watch_all"])).toBe(true);
    expect(isQuietBell(["hub_admin"])).toBe(true);
    expect(isQuietBell(["hub_admin", "notes_watch_all"])).toBe(false);
    expect(isQuietBell(["meeting_leadership"])).toBe(false);
  });

  it("a note about her own lesson (her work was reviewed) still opens that lesson in the app", () => {
    const own = { ...sunnyAnswer.items[0], id: "66666666-6666-4666-8666-666666666666", kind: "ai_training_reviewed", path: "/ai-training/chatgpt/lesson-2" };
    const note = mergeBells([], [parseAppBell({ ...sunnyAnswer, items: [own] }, "sunny", SUNNY)!]).notes[0];
    expect(noteHref(note)).toBe(`${SUNNY}/ai-training/chatgpt/lesson-2`);
  });
});
