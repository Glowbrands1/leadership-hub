import { describe, expect, it } from "vitest";
import { badgeText, DEFAULT_PREFS, headline, isPrefKind, noteHref, parseNotifications, parsePrefs, timeAgo } from "./logic";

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
    expect(DEFAULT_PREFS).toMatchObject({ mention: true, todo_assigned: true, rock_added: true, rock_changed: true, issue_solved: true, recap_saved: true, issue_added: false, edited: false });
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

