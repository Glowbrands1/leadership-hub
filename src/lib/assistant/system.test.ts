import { describe, expect, it } from "vitest";
import { buildSystemPrompt, centralMinutes, centralToday, nextL10 } from "./system";

describe("system prompt", () => {
  it("knows the Leadership L10 is on Monday (its meeting page says Mondays), the same slot the Home card shows", () => {
    expect(nextL10("2026-11-16")).toBe("2026-11-16"); // a Monday
    expect(nextL10("2026-11-15")).toBe("2026-11-16"); // Sunday → the next day
    expect(nextL10("2026-11-10")).toBe("2026-11-16"); // Tuesday → next Monday
    const prompt = buildSystemPrompt({ pathname: "/", date: "2026-11-10" });
    expect(prompt).toContain("every Monday at 9:00 AM CT; the next one is Monday, November 16, 2026");
    expect(prompt).not.toMatch(/every Tuesday/);
    expect(prompt).toContain("Today: Tuesday, November 10, 2026");
  });
  it("carries the rules from testing: measure behind a ranking, follow-up scope, bottom line, Grand Total meaning", () => {
    const prompt = buildSystemPrompt({ pathname: "/", date: "2026-11-10" });
    expect(prompt).toMatch(/name the exact measure, window and report date/);
    expect(prompt).toMatch(/Stay inside that set/);
    expect(prompt).toMatch(/Bottom line/);
    expect(prompt).toContain("Grand Total is the money taken at the salon's register. It does not include members' monthly EFT dues.");
  });
  it("on meeting day, the next L10 is today until 9:00 AM CT, then next week's", () => {
    expect(nextL10("2026-11-16", 8 * 60 + 59)).toBe("2026-11-16");
    expect(nextL10("2026-11-16", 9 * 60)).toBe("2026-11-23");
    expect(nextL10("2026-11-16", 23 * 60)).toBe("2026-11-23");
    // Other days are unaffected by the time.
    expect(nextL10("2026-11-15", 23 * 60)).toBe("2026-11-16");
    const before = buildSystemPrompt({ pathname: "/", date: "2026-11-16", minutes: 8 * 60 });
    expect(before).toContain("the next one is Monday, November 16, 2026");
    const after = buildSystemPrompt({ pathname: "/", date: "2026-11-16", minutes: 10 * 60 });
    expect(after).toContain("today's started at 9:00 AM CT, so the next one is Monday, November 23, 2026");
    expect(centralMinutes(new Date("2026-11-10T15:30:00Z"))).toBe(9 * 60 + 30); // 9:30 AM CST
    expect(centralMinutes(new Date("2026-07-14T14:30:00Z"))).toBe(9 * 60 + 30); // 9:30 AM CDT
  });
  it("drafts notes instead of claiming it cannot notify, and never says a note was sent", () => {
    const prompt = buildSystemPrompt({ pathname: "/", date: "2026-11-10" });
    expect(prompt).toMatch(/call draftNote/);
    expect(prompt).toMatch(/presses Send themselves/);
    expect(prompt).toMatch(/Never say a note was sent/);
    expect(prompt).not.toMatch(/cannot change data, send email or notify anyone/);
    expect(prompt).toMatch(/"@Full Name" in a message means the person picked that teammate/);
  });
  it('"@Name add to your to do" drafts the note card at once, asks at most one question after it, and never sends (QA, 15 Nov 2026)', () => {
    // The owner typed "@Name add to your to do" in the L10 assistant and it asked for details instead of drafting a card.
    // Ask Sunny and Ask Bubbles pass this same prompt through (ops.ts), so the rule lives here once.
    const prompt = buildSystemPrompt({ pathname: "/meetings/stc-dm", date: "2026-11-15" });
    expect(prompt).toMatch(/@-mentions someone and asks them to do something[^.]*call draftNote in that same reply, before asking anything/);
    expect(prompt).toContain("Please add this to your to-do list: …");
    expect(prompt).toMatch(/Do not ask for details first/);
    expect(prompt).toMatch(/at most one short follow-up question after the card/);
    expect(prompt).toMatch(/Never say a note was sent/);
  });
  it("dates the day in Central time, not UTC", () => {
    expect(centralToday(new Date("2026-11-10T04:18:00Z"))).toBe("2026-11-09"); // 10:18 PM CT the evening before
    expect(centralToday(new Date("2026-11-10T15:00:00Z"))).toBe("2026-11-10");
  });
  it('names this week and last week in Central (QA, 18 Nov 2026: "the most recent GM meeting was Nov 10, not last week")', () => {
    const prompt = buildSystemPrompt({ pathname: "/meetings/bcs-gm", date: "2026-11-18" });
    expect(prompt).toContain("This week is Monday, November 16, 2026 to Sunday, November 22, 2026; last week was Monday, November 9, 2026 to Sunday, November 15, 2026.");
    expect(prompt).toContain("every date and time is Central time (CT)");
  });
  it('knows the time of day in CT, and keeps the Leadership L10 out of other meetings (QA, 18 Nov 2026)', () => {
    const prompt = buildSystemPrompt({ pathname: "/meetings/bcs-gm", date: "2026-11-18", minutes: 6 * 60 + 46 });
    expect(prompt).toContain("Now: 6:46 AM CT.");
    expect(buildSystemPrompt({ pathname: "/", date: "2026-11-18", minutes: 13 * 60 + 5 })).toContain("Now: 1:05 PM CT.");
    expect(prompt).toContain("Mention the Leadership L10 only when the question is about it");
  });
});
