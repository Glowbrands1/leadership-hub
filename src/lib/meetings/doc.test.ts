import { describe, expect, it } from "vitest";
import { agendaFor } from "./config";
import {
  buildRecap, markRecapped, formatDuration, formatHeld,
  addWeek, canRank, cellTone, cycleRank, duplicateRock, effectiveAttendees, formatValue, newestFirst, nextWeekEnding, parseCell, parseMention,
  readDoc, rockSections, searchIssues, setCell, shortDate, sortIssues, sortTodos, toggleSolved,
} from "./doc";
import type { Issue, Rock, ScorecardRow } from "./types";

const row = (over: Partial<ScorecardRow> = {}): ScorecardRow => ({
  id: "r1", metric: "Test metric", owner: "Pat Example", goal: "≥ 5%", goalValue: 5, higherIsBetter: true, format: "percent", weeks: [1, 6, null], ...over,
});
const issue = (id: string, over: Partial<Issue> = {}): Issue => ({ id, title: `Issue ${id}`, notes: "", resolved: false, ...over });

describe("readDoc", () => {
  it("shows an empty meeting as empty, never seeded", () => {
    const d = readDoc(null);
    expect([d.scorecard, d.rocks, d.issues, d.todos, d.headlines, d.attendees, d.weekEndings]).toEqual([[], [], [], [], [], [], []]);
    expect(d.cascade).toBe("");
  });
  it("keeps unknown keys so a save writes everything back", () => {
    const d = readDoc({ rocks: [{ id: "a", futureField: 1 }], somethingNew: { x: 1 } });
    expect(d.somethingNew).toEqual({ x: 1 });
    expect((d.rocks[0] as Record<string, unknown>).futureField).toBe(1);
  });
});

describe("attendees", () => {
  it("come from the meeting's own members, not one global list", () => {
    expect(effectiveAttendees("bcs-gm", []).map((a) => a.name)).toEqual(["Curt Bowen", "Marissa Lempka", "Madeline Patterson"]);
    expect(effectiveAttendees("maintenance", []).map((a) => a.name)).toEqual(["Curt Bowen", "Marissa Lempka", "Madeline Patterson", "Jon", "Caden"]);
    expect(effectiveAttendees("stc-dm", [])).toHaveLength(7);
  });
  it("keep each person's saved state by name", () => {
    const saved = [{ id: "x", name: "Curt Bowen", role: "Visionary", shared: true, rating: 9 }];
    const a = effectiveAttendees("leadership", saved);
    expect(a[0]).toMatchObject({ shared: true, rating: 9 });
    expect(a[1].shared).toBe(false);
  });
});

describe("attendee roles", () => {
  it("shows the roles Lovable showed, from the saved attendee or the known list", () => {
    const roles = Object.fromEntries(effectiveAttendees("leadership", []).map((a) => [a.name, a.role]));
    expect(roles).toEqual({ "Curt Bowen": "Visionary", "Marissa Lempka": "Integrator", "Madeline Patterson": "Operations" });
    const saved = [{ id: "x", name: "Curt Bowen", role: "Chief", shared: true, rating: null }];
    expect(effectiveAttendees("leadership", saved)[0]).toMatchObject({ role: "Chief", shared: true }); // a saved role wins
    expect(effectiveAttendees("stc-dm", []).find((a) => a.name === "DJ Wade")?.role).toBe(""); // unknown stays blank
  });
});

describe("agenda", () => {
  it("leadership has no headlines or to-dos; the others have all seven", () => {
    expect(agendaFor("leadership").map((a) => a.key)).toEqual(["business-best", "scorecard", "rocks", "ids", "conclude"]);
    expect(agendaFor("stc-dm")).toHaveLength(7);
  });
});

describe("scorecard", () => {
  it("lists weeks newest first", () => {
    expect(newestFirst({ scorecard: [row()], weekEndings: ["a", "b", "c"] })).toEqual([2, 1, 0]);
  });
  it("formats like Lovable", () => {
    expect(formatValue(5.87, "percent")).toBe("5.87%");
    expect(formatValue(11.6, "percent")).toBe("11.6%");
    expect(formatValue(16.23, "currency")).toBe("$16.23");
    expect(formatValue(30400, "currency")).toBe("$30,400");
    expect(formatValue(null, "percent")).toBe("—");
    expect(shortDate("04/26/2026")).toBe("4/26");
  });
  it("colours: negative red, far below red, close below black, met green, bidirectional never a miss", () => {
    expect(cellTone(row(), -1)).toBe("negative");
    expect(cellTone(row(), 3)).toBe("bad");
    expect(cellTone(row(), 6)).toBe("good");
    expect(cellTone(row(), null)).toBe("empty");
    expect(cellTone(row({ bidirectional: true, higherIsBetter: false, goalValue: 18 }), 25)).toBe("good");
    expect(cellTone(row({ higherIsBetter: false, goalValue: 18 }), 25)).toBe("bad");
  });
  it("black band: within 10% of the goal below it (above it when lower is better), edges included", () => {
    const hi = row({ goalValue: 100, goal: "≥ 100" });
    expect(cellTone(hi, 100)).toBe("good");
    expect(cellTone(hi, 150)).toBe("good");
    expect(cellTone(hi, 99)).toBe("near");
    expect(cellTone(hi, 90)).toBe("near");
    expect(cellTone(hi, 89.9)).toBe("bad");
    const lo = row({ goalValue: 20, higherIsBetter: false });
    expect(cellTone(lo, 20)).toBe("good");
    expect(cellTone(lo, 22)).toBe("near");
    expect(cellTone(lo, 22.1)).toBe("bad");
    expect(cellTone(row({ goalValue: 0, higherIsBetter: false }), 0)).toBe("good");
    expect(cellTone(row({ goalValue: 0, higherIsBetter: false }), 1)).toBe("bad");
  });
  it("a row's own tolerance (percent of the goal) replaces the default, and bad values still win", () => {
    expect(cellTone(row({ goalValue: 100, tolerance: 25 }), 80)).toBe("near");
    expect(cellTone(row({ goalValue: 100, tolerance: 0 }), 99)).toBe("bad");
    expect(cellTone(row({ goalValue: 100, tolerance: -5 }), 95)).toBe("near");
    expect(cellTone(row({ goalValue: 100, tolerance: 25 }), -1)).toBe("negative");
    expect(cellTone(row({ goalValue: 100, tolerance: 25, bidirectional: true }), 10)).toBe("good");
  });
  it("parses typed cells", () => {
    expect(parseCell("$1,200")).toEqual({ ok: true, value: 1200 });
    expect(parseCell("5.87%")).toEqual({ ok: true, value: 5.87 });
    expect(parseCell("  ")).toEqual({ ok: true, value: null });
    expect(parseCell("abc")).toEqual({ ok: false });
  });
  it("adds a week seven days on, with an empty cell for every metric", () => {
    expect(nextWeekEnding("12/28/2026")).toBe("01/04/2027");
    const d = addWeek(readDoc({ scorecard: [row({ weeks: [1, 2] })], weekEndings: ["10/18/2026", "10/25/2026"] }));
    expect(d.weekEndings[2]).toBe("11/01/2026");
    expect(d.scorecard[0].weeks).toEqual([1, 2, null]);
  });
  it("sets one cell without touching the others", () => {
    const d = setCell(readDoc({ scorecard: [row(), row({ id: "r2" })], weekEndings: ["a", "b", "c"] }), "r1", 2, 9);
    expect(d.scorecard[0].weeks).toEqual([1, 6, 9]);
    expect(d.scorecard[1].weeks).toEqual([1, 6, null]);
  });
});

describe("a metric with nothing entered for the newest week", () => {
  it("is not flagged, like Lovable: the empty cell shows a dash and earlier misses keep their own colour", () => {
    const r = row({ weeks: [3, 6, null] });
    expect(cellTone(r, r.weeks[2])).toBe("empty");
    expect(formatValue(r.weeks[2], r.format)).toBe("—");
    expect(cellTone(r, r.weeks[0])).toBe("bad");
    expect(cellTone(r, r.weeks[1])).toBe("good");
  });
});

describe("issues", () => {
  it("ranks the top three first, then open, then solved", () => {
    const list = [issue("a"), issue("b", { rank: 2 }), issue("c", { resolved: true }), issue("d", { rank: 1 })];
    expect(sortIssues(list).map((i) => i.id)).toEqual(["d", "b", "a", "c"]);
  });
  it("an unranked issue takes the lowest free rank, and a fourth does nothing", () => {
    // Changed from "clicking a ranked issue clears it": a click now moves it along 1 -> 2 -> 3 -> none.
    let l = [issue("a"), issue("b"), issue("c"), issue("d")];
    for (const id of ["a", "b", "c"]) l = cycleRank(l, id);
    expect(l.map((i) => i.rank)).toEqual([1, 2, 3, undefined]);
    expect(cycleRank(l, "d")).toEqual(l);
    expect(canRank(l, "d")).toBe(false);
    expect(canRank(l, "a")).toBe(true);
  });
  it("clicking a ranked issue cycles 1 -> 2 -> 3 -> none, skipping ranks others hold, never giving the same rank twice", () => {
    let l = [issue("a"), issue("b")];
    l = cycleRank(l, "a"); // a = 1
    const ranks = (id: string) => l.find((i) => i.id === id)?.rank;
    const seen: (number | undefined)[] = [ranks("a")];
    for (let i = 0; i < 3; i++) {
      l = cycleRank(l, "a");
      seen.push(ranks("a"));
    }
    expect(seen).toEqual([1, 2, 3, undefined]);
    // With b holding 2: a goes 1 -> 3 -> none -> 1, never 2.
    l = cycleRank([issue("a"), issue("b", { rank: 2 })], "a");
    expect(ranks("a")).toBe(1);
    l = cycleRank(l, "a");
    expect(ranks("a")).toBe(3);
    l = cycleRank(l, "a");
    expect(ranks("a")).toBeUndefined();
    l = cycleRank(l, "a");
    expect(ranks("a")).toBe(1);
    for (const n of [1, 2, 3]) expect(l.filter((i) => i.rank === n).length).toBeLessThanOrEqual(1);
  });
  it("a solved issue's old rank does not block a free slot", () => {
    const l = [issue("a", { rank: 1, resolved: true }), issue("b")];
    expect(cycleRank(l, "b").find((i) => i.id === "b")?.rank).toBe(1);
    expect(canRank(l, "a")).toBe(false);
  });
  it("solving clears the rank and stamps the meeting session; reopening undoes it", () => {
    const solved = toggleSolved([issue("a", { rank: 1 })], "a", "S1")[0];
    expect(solved).toMatchObject({ resolved: true, resolvedSession: "S1" });
    expect(solved.rank).toBeUndefined();
    expect(toggleSolved([solved], "a", "S2")[0]).toMatchObject({ resolved: false, resolvedSession: null });
  });
  it("searches titles and notes", () => {
    const l = [issue("a", { title: "Bed moves" }), issue("b", { notes: "talk about beds" }), issue("c")];
    expect(searchIssues(l, "BED").map((i) => i.id)).toEqual(["a", "b"]);
    expect(searchIssues(l, "  ")).toHaveLength(3);
  });
});

describe("rocks", () => {
  const rock = (id: string, owner: string, over: Partial<Rock> = {}): Rock => ({ id, title: id, owner, status: "on-track", milestones: [], ...over });
  it("groups by owner with Company first and hides archived by default", () => {
    const rocks = [rock("a", "Pat"), rock("b", "Company"), rock("c", "Pat", { archived: true })];
    expect(rockSections(rocks, ["Pat", "Sam"], false).map(([o, l]) => [o, l.length])).toEqual([["Company", 1], ["Pat", 1], ["Sam", 0]]);
    expect(rockSections(rocks, ["Pat"], true).find(([o]) => o === "Pat")?.[1]).toHaveLength(2);
  });
  it("duplicates with fresh ids and unticked milestones", () => {
    let n = 0;
    const copy = duplicateRock(rock("a", "Company", { lead: "Pat", milestones: [{ id: "m", text: "x", done: true }] }), "Sam", () => `n${++n}`);
    expect(copy).toMatchObject({ id: "n1", owner: "Sam", lead: undefined });
    expect(copy.milestones[0]).toMatchObject({ id: "n2", done: false });
  });
});

describe("to-dos", () => {
  it("reads an @mention as the owner", () => {
    expect(parseMention("send the deck @mar", ["Curt Bowen", "Marissa Lempka"])).toEqual({ text: "send the deck", owner: "Marissa Lempka" });
    expect(parseMention("no mention", ["Curt"])).toEqual({ text: "no mention" });
    expect(parseMention("hi @zzz", ["Curt"])).toEqual({ text: "hi @zzz" });
  });
  it("sorts overdue, then open, then done", () => {
    const t = [{ done: true }, { done: false, dueDate: "2026-01-01" }, { done: false }];
    expect(sortTodos(t, "2026-06-01").map((x) => `${x.done}${x.dueDate ?? ""}`)).toEqual(["false2026-01-01", "false", "true"]);
  });
});

describe("recap", () => {
  const attendees = [
    { id: "a", name: "Pat", role: "", shared: false, rating: 9 },
    { id: "b", name: "Sam", role: "", shared: false, rating: 10 },
    { id: "c", name: "Alex", role: "", shared: false, rating: null },
  ];
  it("averages only the people who rated, lists open to-dos and this session's solved issues only", () => {
    const d = readDoc({
      cascade: "tell everyone",
      todos: [{ id: "t1", text: "open", owner: "Pat", done: false }, { id: "t2", text: "done", owner: "Pat", done: true }],
      issues: [
        { id: "i1", title: "solved now", resolved: true, resolvedSession: "pending", notes: "" },
        { id: "i2", title: "solved long ago", resolved: true, resolvedSession: "2026-08-24T20:00:00Z", notes: "" },
        { id: "i3", title: "still open", resolved: false, notes: "" },
      ],
    });
    const r = buildRecap(d, attendees, "pending", "S1", 3600);
    expect(r.ratingAvg).toBe(9.5);
    expect(r.openTodos).toHaveLength(1);
    expect(r.resolvedIssues).toEqual(["solved now"]);
    expect(r).toMatchObject({ sessionId: "S1", cascade: "tell everyone", durationSeconds: 3600 });
    expect(r.attendees).toEqual([{ name: "Pat", rating: 9 }, { name: "Sam", rating: 10 }, { name: "Alex", rating: null }]);
  });
  it("has no average when nobody rated", () => {
    expect(buildRecap(readDoc({}), attendees.map((a) => ({ ...a, rating: null })), "pending", "S1").ratingAvg).toBeNull();
  });
  it("moves this session's solved issues to the recap session so a later recap never repeats them", () => {
    const issues = [issue("a", { resolved: true, resolvedSession: "pending" }), issue("b", { resolved: true, resolvedSession: "old" })];
    const next = markRecapped(issues, "pending", "S1");
    expect(next.map((i) => i.resolvedSession)).toEqual(["S1", "old"]);
    expect(buildRecap(readDoc({ issues: next }), [], "pending", "S2").resolvedIssues).toEqual([]);
  });
  it("formats dates and durations", () => {
    expect(formatHeld("2026-10-26T16:23:24.355+00:00")).toBe("Oct 26, 2026");
    expect(formatDuration(0)).toBe("—");
    expect(formatDuration(2700)).toBe("45 min");
    expect(formatDuration(6347)).toBe("1 h 46 min");
  });
});
