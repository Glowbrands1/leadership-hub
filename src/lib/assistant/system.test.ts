import { describe, expect, it } from "vitest";
import { buildSystemPrompt, centralToday, nextL10 } from "./system";

describe("system prompt", () => {
  it("knows the L10 is on Tuesday (the Home footer's slot), never Monday", () => {
    expect(nextL10("2026-11-10")).toBe("2026-11-10"); // a Tuesday
    expect(nextL10("2026-11-09")).toBe("2026-11-10"); // Monday → the next day
    expect(nextL10("2026-11-11")).toBe("2026-11-17");
    const prompt = buildSystemPrompt({ pathname: "/", date: "2026-11-09" });
    expect(prompt).toContain("every Tuesday at 9:00 AM CT; the next one is Tuesday, November 10, 2026");
    expect(prompt).toContain("Today: Monday, November 9, 2026");
  });
  it("carries the rules from testing: measure behind a ranking, follow-up scope, bottom line, Grand Total meaning", () => {
    const prompt = buildSystemPrompt({ pathname: "/", date: "2026-11-10" });
    expect(prompt).toMatch(/name the exact measure, window and report date/);
    expect(prompt).toMatch(/Stay inside that set/);
    expect(prompt).toMatch(/Bottom line/);
    expect(prompt).toContain("Grand Total is the money taken at the salon's register. It does not include members' monthly EFT dues.");
  });
  it("dates the day in Central time, not UTC", () => {
    expect(centralToday(new Date("2026-11-10T04:18:00Z"))).toBe("2026-11-09"); // 10:18 PM CT the evening before
    expect(centralToday(new Date("2026-11-10T15:00:00Z"))).toBe("2026-11-10");
  });
});
