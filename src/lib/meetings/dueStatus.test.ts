import { describe, expect, it } from "vitest";
import { businessDate, daysUntil, dueState, milestoneState, ROCK_SOON_DAYS, rockState, TODO_SOON_DAYS, todoState } from "./dueStatus";

const TODAY = "2026-11-01";
const plus = (n: number) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);

describe("thresholds", () => {
  it("are named constants (to-dos 3 days, rocks and milestones 14 days)", () => {
    expect(TODO_SOON_DAYS).toBe(3);
    expect(ROCK_SOON_DAYS).toBe(14);
  });
});

describe("daysUntil", () => {
  it("counts calendar days, across month and year ends", () => {
    expect(daysUntil("2026-11-01", "2026-11-01")).toBe(0);
    expect(daysUntil("2026-11-02", "2026-11-01")).toBe(1);
    expect(daysUntil("2026-10-31", "2026-11-01")).toBe(-1);
    expect(daysUntil("2027-01-01", "2026-12-31")).toBe(1);
    expect(daysUntil("2024-03-01", "2024-02-28")).toBe(2); // leap year
  });
  it("is null for a missing or impossible date", () => {
    for (const bad of [undefined, "", "Next wk", "2026-02-31", "11/01/2026", "2026-13-01"]) expect(daysUntil(bad, TODAY)).toBeNull();
    expect(daysUntil("2026-11-01", "garbage")).toBeNull();
  });
});

describe("to-dos", () => {
  const t = (offset: number | null, done = false) => ({ done, dueDate: offset === null ? undefined : plus(offset) });
  it("edges: yesterday overdue; today, tomorrow and +3 due soon; +4 and later neutral", () => {
    expect(todoState(t(-1), TODAY)).toBe("overdue");
    expect(todoState(t(0), TODAY)).toBe("soon");
    expect(todoState(t(1), TODAY)).toBe("soon");
    expect(todoState(t(3), TODAY)).toBe("soon");
    expect(todoState(t(4), TODAY)).toBe("none");
    expect(todoState(t(30), TODAY)).toBe("none");
  });
  it("no date, or a text like 'Next wk', is neutral", () => {
    expect(todoState(t(null), TODAY)).toBe("none");
    expect(todoState({ done: false, dueDate: "Next wk" }, TODAY)).toBe("none");
  });
  it("done wins over overdue and over due soon", () => {
    expect(todoState(t(-10, true), TODAY)).toBe("done");
    expect(todoState(t(1, true), TODAY)).toBe("done");
    expect(todoState(t(null, true), TODAY)).toBe("done");
  });
});

describe("rocks and milestones", () => {
  const r = (offset: number | null, status = "on-track") => ({ status, dueDate: offset === null ? undefined : plus(offset) });
  it("edges: past due overdue; today to +14 due soon; +15 neutral", () => {
    expect(rockState(r(-1), TODAY)).toBe("overdue");
    expect(rockState(r(0), TODAY)).toBe("soon");
    expect(rockState(r(14), TODAY)).toBe("soon");
    expect(rockState(r(15), TODAY)).toBe("none");
    expect(rockState(r(null), TODAY)).toBe("none");
  });
  it("a Done rock is done whatever its date, and an off-track rock is not flagged by its status alone", () => {
    expect(rockState(r(-30, "done"), TODAY)).toBe("done");
    expect(rockState(r(5, "done"), TODAY)).toBe("done");
    expect(rockState(r(60, "off-track"), TODAY)).toBe("none");
  });
  it("milestones: done green, past due red, within 14 days orange", () => {
    expect(milestoneState({ done: true, dueDate: plus(-5) }, TODAY)).toBe("done");
    expect(milestoneState({ done: false, dueDate: plus(-1) }, TODAY)).toBe("overdue");
    expect(milestoneState({ done: false, dueDate: plus(14) }, TODAY)).toBe("soon");
    expect(milestoneState({ done: false, dueDate: plus(15) }, TODAY)).toBe("none");
  });
  it("dueState uses the soon window it is given", () => {
    expect(dueState({ done: false, dueDate: plus(7) }, TODAY, 7)).toBe("soon");
    expect(dueState({ done: false, dueDate: plus(8) }, TODAY, 7)).toBe("none");
  });
});

describe("businessDate (Central, not UTC)", () => {
  it("an evening in Chicago is still that day, though UTC has moved on", () => {
    expect(businessDate(new Date("2026-11-02T02:30:00Z"))).toBe("2026-11-01"); // 8:30 pm CST on Nov 1
    expect(businessDate(new Date("2026-11-01T04:59:00Z"))).toBe("2026-10-31"); // 11:59 pm CDT on Oct 31
    expect(businessDate(new Date("2026-11-01T05:01:00Z"))).toBe("2026-11-01"); // just after midnight CDT
  });
  it("follows daylight saving time", () => {
    expect(businessDate(new Date("2026-07-01T04:30:00Z"))).toBe("2026-06-30"); // CDT = UTC-5
    expect(businessDate(new Date("2026-12-01T05:30:00Z"))).toBe("2026-11-30"); // CST = UTC-6
  });
});
