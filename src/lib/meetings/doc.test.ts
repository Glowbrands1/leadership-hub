import { describe, expect, it } from "vitest";
import { agendaFor } from "./config";
import { mergeThreeWay } from "./merge";
import {
  buildRecap, markRecapped, formatDuration, formatHeld,
  addWeek, canVote, cellTone, hasGoal, isMiss, duplicateRock, groupRanks, myRank, previousOrder, tallyVotes, toggleVote, usesPreviousOrder, effectiveAttendees, formatValue, newestFirst, nextWeekEnding, parseCell, parseMention,
  readDoc, keepHiddenAttendees, rockSections, searchIssues, setCell, shortDate, sortIssues, sortTodos, toggleSolved, weekDate, issueTerm, recentlySolved,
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
    // Changed on purpose 17 Nov 2026: the BCS GM L10 shows its General Managers (from Woven) after the leaders, and each
    // STC SD L10 its DM and the district's Salon Directors.
    // Changed on purpose 18 Nov 2026 (the owner: "check woven, make sure they can all rate the meeting ... in the drop
    // down"): the GM L10 adds the BCS leaders who attend it in Bloom Growth, Kearney's GM and the AGMs of the stores
    // with no GM; each SD L10 adds the ASD who runs a salon with no Salon Director.
    expect(effectiveAttendees("bcs-gm", []).map((a) => a.name)).toEqual([
      "Curt Bowen", "Marissa Lempka", "Madeline Patterson", "Colene Schildt", "DJ Wade", "Amber Krueger", "Crystal Robinson",
      "Andrea Roe", "Isabelle Nelson", "Erika Smith", "Jordan Bolte", "Aliza Bourne", "Ella Johnson", "Jessa McTighe",
    ]);
    // Changed on purpose 28 Dec 2026 (Madeline): St. Joseph leaves Sarah's district and meets with Kansas City.
    expect(effectiveAttendees("stc-sd-three", []).map((a) => a.name)).toEqual(["Shelley Harrison", "Veronica Farris", "Kaitlyn Mazzei", "Kylie Burt"]);
    expect(effectiveAttendees("maintenance", []).map((a) => a.name)).toEqual(["Cory Frasier", "Jon Baumgartner", "Caden Bowen", "Curt Bowen", "Marissa Lempka", "Matt Skaggs"]);
    expect(effectiveAttendees("bcs-dm", [])).toHaveLength(7);
    // Changed on purpose 13 Nov 2026: the STC DM L10 shows its three DMs only, and has no Headlines (its leader asked).
    // Changed on purpose 7 Dec 2026 (Pau): NE Central's DM is no longer with the company.
    expect(effectiveAttendees("stc-dm", []).map((a) => a.name)).toEqual(["Sarah Cotton", "Shelley Harrison"]);
  });
  it('everyone in Woven who runs a store or salon is listed, so each can rate the meeting and own items ("check woven, make sure they can all rate the meeting", 18 Nov 2026)', () => {
    const names = (key: Parameters<typeof effectiveAttendees>[0]) => effectiveAttendees(key, []).map((a) => a.name);
    expect(names("stc-sd-two")).toContain("Kateryna Wiggam"); // Lincoln Pine Lake, Omaha NE from Jan 2027 (Madeline, 28 Dec 2026)
    expect(names("stc-sd-two")).toEqual(expect.arrayContaining(["Erin Nelson", "Grace Heusinkvelt"])); // Omaha Maple, Omaha Center
    expect(names("stc-sd-three")).toContain("Kaitlyn Mazzei"); // Shawnee
    expect(names("bcs-gm")).toEqual(expect.arrayContaining(["Erika Smith", "Aliza Bourne", "Ella Johnson", "Jessa McTighe", "Crystal Robinson", "Amber Krueger"]));
    for (const key of ["bcs-gm", "stc-sd-one", "stc-sd-two", "stc-sd-three"] as const) {
      expect(names(key).every((n) => n.includes(" "))).toBe(true); // a full name for every first name
      expect(new Set(names(key)).size).toBe(names(key).length);
    }
  });
  it("keep each person's saved state by name", () => {
    const saved = [{ id: "x", name: "Curt Bowen", role: "Visionary", shared: true, rating: 9 }];
    const a = effectiveAttendees("leadership", saved);
    expect(a[0]).toMatchObject({ shared: true, rating: 9 });
    expect(a[1].shared).toBe(false);
  });
});

describe("people taken off a meeting's display list (STC DM L10, 13 Nov 2026)", () => {
  const saved = [
    { id: "att-sarah", name: "Sarah Cotton", role: "", shared: true, rating: 8 },
    { id: "att-dj", name: "DJ Wade", role: "", shared: true, rating: 9 },
    { id: "att-colene", name: "Colene Schildt", role: "", shared: false, rating: 7 },
    // 7 Dec 2026: someone who left the company (invented name): their past rating stays saved.
    { id: "att-robin", name: "Robin Example", role: "District Manager", shared: true, rating: 9 },
  ];
  it("are hidden from the page, never deleted: saving the segue keeps their saved rows as they were", () => {
    const shown = effectiveAttendees("stc-dm", saved);
    expect(shown.map((a) => a.name)).toEqual(["Sarah Cotton", "Shelley Harrison"]);
    expect(shown[0]).toMatchObject({ shared: true, rating: 8 }); // still on the list: state kept
    const next = keepHiddenAttendees(saved, shown.map((a) => (a.name === "Shelley Harrison" ? { ...a, shared: true } : a)));
    expect(next.map((a) => a.name)).toEqual(["Sarah Cotton", "Shelley Harrison", "DJ Wade", "Colene Schildt", "Robin Example"]);
    expect(next.find((a) => a.name === "Robin Example")).toEqual(saved[3]);
    expect(next.find((a) => a.name === "DJ Wade")).toEqual(saved[1]);
    expect(next.find((a) => a.name === "Colene Schildt")).toEqual(saved[2]);
  });
  it("rocks owned by someone no longer listed still show, under their name (nothing is hidden or lost)", () => {
    const rocks = [{ id: "r1", title: "Open the new salon", owner: "DJ Wade", status: "on-track", milestones: [] }] as Rock[];
    const sections = rockSections(rocks, ["Sarah Cotton", "Shelley Harrison", "Robin Example"], false);
    expect(sections.map(([who, list]) => [who, list.length])).toEqual([["DJ Wade", 1]]);
  });
  it("the other meetings' lists are unchanged", () => {
    expect(effectiveAttendees("leadership", []).map((a) => a.name)).toEqual(["Curt Bowen", "Marissa Lempka", "Madeline Patterson"]);
    expect(effectiveAttendees("bcs-dm", []).map((a) => a.name)).toEqual(["Curt Bowen", "Marissa Lempka", "Madeline Patterson", "Colene Schildt", "DJ Wade", "Amber Krueger", "Crystal Robinson"]);
  });
});

describe("attendee roles", () => {
  it("shows the roles Lovable showed, from the saved attendee or the known list", () => {
    const roles = Object.fromEntries(effectiveAttendees("leadership", []).map((a) => [a.name, a.role]));
    expect(roles).toEqual({ "Curt Bowen": "Visionary", "Marissa Lempka": "Integrator", "Madeline Patterson": "Operations" });
    const saved = [{ id: "x", name: "Curt Bowen", role: "Chief", shared: true, rating: null }];
    expect(effectiveAttendees("leadership", saved)[0]).toMatchObject({ role: "Chief", shared: true }); // a saved role wins
    expect(effectiveAttendees("bcs-dm", []).find((a) => a.name === "DJ Wade")?.role).toBe(""); // unknown stays blank (was checked on stc-dm, which no longer lists DJ)
    expect(effectiveAttendees("stc-dm", []).find((a) => a.name === "Shelley Harrison")?.role).toBe("District Manager");
  });
});

describe("agenda", () => {
  it("leadership has no headlines or to-dos; the others have all seven", () => {
    expect(agendaFor("leadership").map((a) => a.key)).toEqual(["business-best", "scorecard", "rocks", "ids", "conclude"]);
    expect(agendaFor("maintenance")).toHaveLength(7); // was bcs-dm until 15 Nov 2026 and bcs-gm until 17 Nov 2026 (each took its own agenda)
    expect(agendaFor("bcs-dm").map((a) => a.key)).toEqual(["business-best", "scorecard", "rocks", "todos", "ids", "conclude"]);
    expect(agendaFor("stc-dm").map((a) => a.key)).toEqual(["business-best", "scorecard", "rocks", "todos", "ids", "conclude"]); // no Headlines since 13 Nov 2026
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
    expect(weekDate("04/26/2026")).toBe("4/26/2026");
    expect(weekDate(undefined)).toBe("");
  });
  it("colours: negative red, far below red, close below black, met green, bidirectional never a miss", () => {
    expect(cellTone(row(), -1)).toBe("negative");
    expect(cellTone(row(), 3)).toBe("bad");
    expect(cellTone(row(), 6)).toBe("good");
    expect(cellTone(row(), null)).toBe("empty");
    expect(cellTone(row({ bidirectional: true, higherIsBetter: false, goalValue: 18 }), 25)).toBe("good");
    expect(cellTone(row({ higherIsBetter: false, goalValue: 18 }), 25)).toBe("bad");
  });
  it('a metric with no goal is never green or red ("leave goals blank", owner, 18 Nov 2026: the STC SD L10 scorecards)', () => {
    const blank = row({ goal: "", goalValue: 0 });
    expect(cellTone(blank, 12.5)).toBe("plain");
    expect(cellTone(blank, 0)).toBe("plain");
    expect(cellTone(blank, null)).toBe("empty");
    expect(cellTone(blank, -3)).toBe("negative");
    expect(cellTone(row({ goal: "   ", goalValue: 0, higherIsBetter: false }), 40)).toBe("plain");
    expect(isMiss(blank, 12.5)).toBe(false);
    expect(hasGoal(blank)).toBe(false);
    expect(hasGoal(row())).toBe(true);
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
  // Per-person ranking: each person their own 1, 2, 3; the room's order is the tally.
  const curt = { id: "u-curt", name: "Curt" };
  const marissa = { id: "u-marissa", name: "Marissa" };
  const madeline = { id: "u-madeline", name: "Madeline" };
  it("a press gives the person's lowest free number; a fourth does nothing; it never cycles 1 -> 2 -> 3", () => {
    let l = [issue("a"), issue("b"), issue("c"), issue("d")];
    for (const id of ["a", "b", "c"]) l = toggleVote(l, id, curt);
    expect(l.map((i) => myRank(i, curt.id))).toEqual([1, 2, 3, undefined]);
    expect(toggleVote(l, "d", curt)).toEqual(l);
    expect(canVote(l, "d", curt.id)).toBe(false);
    expect(canVote(l, "a", curt.id)).toBe(true);
    // Pressing a ranked issue again clears it (does not move it to 2 or 3).
    l = toggleVote(l, "a", curt);
    expect(myRank(l[0], curt.id)).toBeUndefined();
    expect(l[0].votes).toBeUndefined();
    // The freed number is the next one given out.
    l = toggleVote(l, "d", curt);
    expect(myRank(l[3], curt.id)).toBe(1);
  });
  it("each person has their own 1, 2, 3; another person's press never changes yours", () => {
    let l = [issue("a"), issue("b")];
    l = toggleVote(l, "a", curt); // Curt: a = 1
    l = toggleVote(l, "a", marissa); // Marissa: a = 1 as well
    l = toggleVote(l, "b", marissa); // Marissa: b = 2
    expect(l[0].votes).toEqual({ "u-curt": { rank: 1, name: "Curt" }, "u-marissa": { rank: 1, name: "Marissa" } });
    expect(myRank(l[1], marissa.id)).toBe(2);
    expect(myRank(l[1], curt.id)).toBeUndefined();
    l = toggleVote(l, "a", marissa); // Marissa clears hers
    expect(l[0].votes).toEqual({ "u-curt": { rank: 1, name: "Curt" } });
    for (const who of [curt, marissa]) for (const n of [1, 2, 3]) expect(l.filter((i) => myRank(i, who.id) === n).length).toBeLessThanOrEqual(1);
  });
  it("tallies the room: most #1, then #2, then #3, then title; names per number", () => {
    let l = [issue("a", { title: "Alpha" }), issue("b", { title: "Bravo" }), issue("c", { title: "Charlie" }), issue("d", { title: "Delta" })];
    l = toggleVote(l, "b", curt); // Curt: b1
    l = toggleVote(l, "c", curt); // Curt: c2
    l = toggleVote(l, "b", marissa); // Marissa: b1
    l = toggleVote(l, "a", marissa); // Marissa: a2
    l = toggleVote(l, "c", madeline); // Madeline: c1
    const t = tallyVotes(l);
    expect(t.map((r) => r.issue.id)).toEqual(["b", "c", "a"]);
    expect(t[0].names).toEqual({ 1: ["Curt", "Marissa"], 2: [], 3: [] });
    expect(t[1]).toMatchObject({ names: { 1: ["Madeline"], 2: ["Curt"], 3: [] }, total: 2 });
    expect([...groupRanks(l)]).toEqual([["b", 1], ["c", 2], ["a", 3]]);
    expect(sortIssues(l).map((i) => i.id)).toEqual(["b", "c", "a", "d"]);
    // A tie on every count falls back to the title.
    const tie = tallyVotes([issue("y", { title: "Yes", votes: { u1: { rank: 1, name: "A" } } }), issue("x", { title: "Ex", votes: { u2: { rank: 1, name: "B" } } })]);
    expect(tie.map((r) => r.issue.id)).toEqual(["x", "y"]);
  });
  it("solving or deleting an issue releases its votes", () => {
    let l = [issue("a"), issue("b")];
    l = toggleVote(l, "a", curt);
    l = toggleSolved(l, "a", "S1");
    expect(l[0].votes).toBeUndefined();
    expect(tallyVotes(l)).toEqual([]);
    // The released number is free again for that person.
    l = toggleVote(l, "b", curt);
    expect(myRank(l[1], curt.id)).toBe(1);
    // A solved issue cannot be ranked.
    expect(canVote(l, "a", curt.id)).toBe(false);
    expect(toggleVote(l, "a", curt)).toEqual(l);
  });
  it("keeps the old shared ranks: they order the list until someone votes, and are never removed by voting", () => {
    let l = [issue("a"), issue("b", { rank: 2 }), issue("c", { rank: 1 }), issue("d", { rank: 3 })];
    expect(usesPreviousOrder(l)).toBe(true);
    expect([...groupRanks(l)]).toEqual([["b", 2], ["c", 1], ["d", 3]]);
    expect(sortIssues(l).map((i) => i.id)).toEqual(["c", "b", "d", "a"]);
    expect(previousOrder(l).map((i) => i.id)).toEqual(["c", "b", "d"]);
    l = toggleVote(l, "a", curt);
    expect(usesPreviousOrder(l)).toBe(false);
    expect([...groupRanks(l)]).toEqual([["a", 1]]);
    expect(l.map((i) => i.rank)).toEqual([undefined, 2, 1, 3]); // still stored
  });
  it("two people voting at the same moment both keep their votes (stale-save merge)", () => {
    const base = { issues: [issue("a"), issue("b")] };
    const mine = { issues: toggleVote(base.issues, "a", curt) };
    const theirs = { issues: toggleVote(toggleVote(base.issues, "a", marissa), "b", marissa) };
    const { merged, conflicts } = mergeThreeWay(base, mine, theirs, "", "remote");
    expect(conflicts).toEqual([]);
    const issues = (merged as { issues: Issue[] }).issues;
    expect(issues[0].votes).toEqual({ "u-marissa": { rank: 1, name: "Marissa" }, "u-curt": { rank: 1, name: "Curt" } });
    expect(myRank(issues[1], marissa.id)).toBe(2);
  });
  it("solving clears the rank and stamps the meeting session; reopening undoes it", () => {
    const solved = toggleSolved([issue("a", { rank: 1 })], "a", "S1")[0];
    expect(solved).toMatchObject({ resolved: true, resolvedSession: "S1" });
    expect(solved.rank).toBeUndefined();
    expect(toggleSolved([solved], "a", "S2")[0]).toMatchObject({ resolved: false, resolvedSession: null });
  });
  it("records when an issue was solved, clears it on reopen, and lists the most recently solved first", () => {
    const a = toggleSolved([issue("a")], "a", "S1", "2026-11-10T12:00:00.000Z")[0];
    expect(a.resolvedAt).toBe("2026-11-10T12:00:00.000Z");
    expect(toggleSolved([a], "a", "S2")[0].resolvedAt).toBeUndefined();
    const b = { ...issue("b"), resolved: true, resolvedAt: "2026-11-12T12:00:00.000Z" };
    const old = { ...issue("c"), resolved: true };
    expect(recentlySolved([old, a, issue("d"), b]).map((i) => i.id)).toEqual(["b", "a", "c"]);
  });
  it("treats an issue without a term as short-term", () => {
    expect(issueTerm(issue("a"))).toBe("short");
    expect(issueTerm({ ...issue("a"), term: "long" })).toBe("long");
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
    expect(rockSections(rocks, ["Pat", "Sam"], false).map(([o, l]) => [o, l.length])).toEqual([["Company", 1], ["Pat", 1]]);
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
  it("carries the meeting's shared notes (doc.meetingNotes) into the recap, and leaves them out when there are none (15 Nov 2026)", () => {
    expect(buildRecap(readDoc({ meetingNotes: "Talked about the schedule" }), attendees, "pending", "S1").notes).toBe("Talked about the schedule");
    expect(buildRecap(readDoc({ meetingNotes: "   " }), attendees, "pending", "S1")).not.toHaveProperty("notes");
    expect(buildRecap(readDoc({}), attendees, "pending", "S1")).not.toHaveProperty("notes");
  });
  it("counts the meeting's to-dos done of all, and keeps each solved issue's owner when it has one (15 Nov 2026)", () => {
    const d = readDoc({
      todos: [
        { id: "t1", text: "a", owner: "Pat", done: true, due: "Next wk" },
        { id: "t2", text: "b", owner: "Pat", done: false, due: "Next wk" },
        { id: "t3", text: "c", owner: "Sam", done: true, due: "Next wk" },
      ],
      issues: [
        { id: "i1", title: "With owner", resolved: true, resolvedSession: "pending", notes: "", owner: "Sam Sample" },
        { id: "i2", title: "No owner", resolved: true, resolvedSession: "pending", notes: "" },
      ],
    });
    const r = buildRecap(d, attendees, "pending", "S1");
    expect([r.todosDone, r.todosTotal]).toEqual([2, 3]);
    expect(r.resolvedIssues).toEqual([{ title: "With owner", owner: "Sam Sample" }, "No owner"]);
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
