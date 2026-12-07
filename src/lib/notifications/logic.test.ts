import { describe, expect, it } from "vitest";
import { badgeText, DEFAULT_PREFS, headline, isPrefKind, KIND_LABEL, noteHref, parseNotifications, parsePrefs, timeAgo } from "./logic";
import { VISIBLE_PREF_KINDS } from "./types";

describe("notification text", () => {
  it("words each kind and shows how many changes one note stands for", () => {
    expect(headline({ kind: "mention", actor_name: "Pat Example", count: 1 })).toBe("Pat Example mentioned you");
    expect(headline({ kind: "todo_assigned", actor_name: null, count: 3 })).toBe("Someone gave you a to-do (3 times)");
    expect(headline({ kind: "more", actor_name: "x", count: 6 })).toBe("More activity");
  });
  it("links to the meeting only for a well-formed key", () => {
    expect(noteHref({ meeting_key: "bcs-dm" })).toBe("/meetings/bcs-dm");
    expect(noteHref({ meeting_key: "../../evil" })).toBe("/meetings");
  });
  it("formats times", () => {
    const now = Date.parse("2026-11-01T12:00:00Z");
    expect(timeAgo("2026-11-01T11:59:40Z", now)).toBe("Just now");
    expect(timeAgo("2026-11-01T11:55:00Z", now)).toBe("5 min ago");
    expect(timeAgo("2026-11-01T09:00:00Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-10-30T12:00:00Z", now)).toBe("2 d ago");
    expect(timeAgo("nope", now)).toBe("");
  });
  it('shows an older date in Central time, whatever the viewer\'s zone ("the timezone for all should be in CT", owner, 18 Nov 2026)', () => {
    const now = Date.parse("2026-11-18T12:00:00Z");
    // 03:00 UTC on 1 Oct is still 30 Sep (10 PM) in Central.
    expect(timeAgo("2026-10-01T03:00:00Z", now)).toBe("Sep 30");
  });
  it("caps the bell number", () => {
    expect([badgeText(0), badgeText(-1), badgeText(7), badgeText(99), badgeText(100), badgeText(Number.NaN)]).toEqual(["", "", "7", "99", "99+", ""]);
  });
});

describe("defaults and parsing", () => {
  it("matches the approved defaults", () => {
    // issue_added was off ("chatty") until Paulyne asked for every attendee to hear about adds (23 Nov 2026); see below.
    expect(DEFAULT_PREFS).toMatchObject({ mention: true, todo_assigned: true, rock_added: true, rock_changed: true, issue_solved: true, recap_saved: true, issue_added: true, edited: false });
  });
  it("accepts only known kinds", () => {
    expect(isPrefKind("mention")).toBe(true);
    expect(isPrefKind("more")).toBe(false);
    expect(isPrefKind("__proto__")).toBe(false);
  });
  it("drops malformed rows, trims the excerpt and fills gaps", () => {
    const rows = parseNotifications([
      { id: "1", kind: "mention", meeting_key: "leadership", meeting_name: "Leadership L10", excerpt: "x".repeat(300), count: 2, created_at: "a", updated_at: "b", read_at: null },
      { id: "2", kind: "bogus", meeting_key: "leadership" },
      null,
      { id: "3", kind: "more", meeting_key: "bcs-dm", count: 0 },
    ]);
    expect(rows?.map((r) => r.id)).toEqual(["1", "3"]);
    expect(rows?.[0].excerpt).toHaveLength(140);
    expect(rows?.[1].count).toBe(1);
    expect(parseNotifications("nope")).toBeNull();
  });
  it("fills preference gaps with defaults", () => {
    expect(parsePrefs({ mention: false, issue_added: true, extra: 1 })).toMatchObject({ mention: false, issue_added: true, recap_saved: true });
    expect(parsePrefs(null)).toBeNull();
    expect(parsePrefs([])).toBeNull();
  });
});

describe("notes (kind message)", () => {
  it("reads as a note from a person, is on by default and can be switched off", () => {
    expect(headline({ kind: "message", actor_name: "Pat Example", count: 1 })).toBe("Pat Example sent you a note");
    expect(DEFAULT_PREFS.message).toBe(true);
    expect(isPrefKind("message")).toBe(true);
  });
  it("keeps up to 500 characters of a note (other kinds stay at 140)", () => {
    const row = (kind: string) => ({ id: "n1", kind, meeting_key: "leadership", excerpt: "x".repeat(600) });
    expect(parseNotifications([row("message")])![0].excerpt).toHaveLength(500);
    expect(parseNotifications([row("mention")])![0].excerpt).toHaveLength(140);
  });
});

// Paulyne, 23 Nov 2026: "can we get notifications for all people attendees when someone resolve or add or archived
// something in the meeting they are attendees in". The database sends them (20261209120000); these are the words.
describe("meeting activity for every attendee", () => {
  it("is on by default, with a switch for each kind", () => {
    expect(DEFAULT_PREFS).toMatchObject({ issue_added: true, issue_solved: true, item_added: true, item_resolved: true, item_archived: true });
    for (const k of ["item_added", "item_resolved", "item_archived"]) {
      expect(isPrefKind(k)).toBe(true);
      expect(VISIBLE_PREF_KINDS).toContain(k);
    }
  });
  it("says who added, resolved or archived what", () => {
    expect(headline({ kind: "item_added", actor_name: "Pat Example", count: 1, item_id: "todos:t1" })).toBe("Pat Example added a to-do");
    expect(headline({ kind: "item_added", actor_name: "Pat Example", count: 1, item_id: "headlines:h1" })).toBe("Pat Example added a headline");
    expect(headline({ kind: "item_resolved", actor_name: "Pat Example", count: 1, item_id: "todos:t1" })).toBe("Pat Example completed a to-do");
    expect(headline({ kind: "item_resolved", actor_name: null, count: 1, item_id: "rocks:r1" })).toBe("Someone completed a rock");
    expect(headline({ kind: "item_archived", actor_name: "Pat Example", count: 2, item_id: "rocks:r1" })).toBe("Pat Example archived a rock (2 times)");
    expect(headline({ kind: "issue_added", actor_name: "Pat Example", count: 1, item_id: "issues:i1" })).toBe("Pat Example added an issue");
  });
  it("keeps the new kinds when the bell reads them", () => {
    const rows = parseNotifications(["item_added", "item_resolved", "item_archived"].map((kind, i) => ({ id: String(i), kind, meeting_key: "leadership", item_id: "rocks:r1" })));
    expect(rows?.map((r) => r.kind)).toEqual(["item_added", "item_resolved", "item_archived"]);
  });
});

describe("a meeting time change note (the owner, 27 Nov 2026: \"get people notified for time changes if they are attendee\")", () => {
  it("says who changed the time and opens the Calendar; it can be switched off", () => {
    expect(headline({ kind: "schedule_changed", actor_name: "Pat Example", count: 1 })).toBe("Pat Example changed the meeting time");
    expect(noteHref({ kind: "schedule_changed", meeting_key: "stc-dm" })).toBe("/meetings/calendar");
    expect(DEFAULT_PREFS.schedule_changed).toBe(true);
    expect(KIND_LABEL.schedule_changed.title).toBe("A meeting's time changes");
  });
});

describe('an AI Training submission note (Pau, 3 Dec 2026: "she should get notified too in the leadership hub")', () => {
  it("says who submitted and opens the submissions waiting for review, not a meeting", () => {
    expect(headline({ kind: "ai_training_submission", actor_name: "Sample Person", count: 1 })).toBe("Sample Person submitted their AI Training work");
    expect(headline({ kind: "ai_training_submission", actor_name: null, count: 2 })).toBe("Someone submitted their AI Training work (2 times)");
    expect(noteHref({ kind: "ai_training_submission", meeting_key: "" })).toBe("/ai-training/manage?tab=submissions");
    // Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub".
    expect(headline({ kind: "ai_training_submission", actor_name: "Dana Whitlock", count: 1, item_id: "sunny:6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f" })).toBe("Dana Whitlock submitted their AI Training work in Ask Sunny");
    expect(headline({ kind: "ai_training_submission", actor_name: "Ellis Marsh", count: 2, item_id: "bubbles:6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f" })).toBe("Ellis Marsh submitted their AI Training work in Ask Bubbles (2 times)");
    expect(headline({ kind: "ai_training_submission", actor_name: "Dana Whitlock", count: 1, item_id: "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f" })).toBe("Dana Whitlock submitted their AI Training work");
  });
  it("keeps a note with no meeting (the list returns an empty key and 'AI Training')", () => {
    const [n] = parseNotifications([
      { id: "n1", kind: "ai_training_submission", meeting_key: "", meeting_name: "AI Training", item_id: "s1", excerpt: "Lesson 1", actor_name: "Sample Person", count: 1, created_at: "2026-12-03T10:00:00Z", updated_at: "2026-12-03T10:00:00Z", read_at: null },
    ])!;
    expect(n).toMatchObject({ kind: "ai_training_submission", meeting_key: "", meeting_name: "AI Training", excerpt: "Lesson 1" });
  });
  it("is on by default and can be switched off in settings", () => {
    expect(DEFAULT_PREFS.ai_training_submission).toBe(true);
    expect(isPrefKind("ai_training_submission")).toBe(true);
    expect(VISIBLE_PREF_KINDS).toContain("ai_training_submission");
    expect(KIND_LABEL.ai_training_submission.title).toMatch(/AI Training/);
  });
});
