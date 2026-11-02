import { describe, expect, it } from "vitest";
import { parseExport } from "./importer";
import { EXAMPLE_EXPORT } from "./example.test-data";
import { defaultQuarter, defaultYear, fmtDate, fmtLike, glideRow, glideYears, latestQ, legacyView, num, paceOf, pctOf, readTrackerV2, rockGroups, rockScore, rockTrend, type TRock } from "./v2";

describe("the tracker app's number rules", () => {
  it("num reads the first number with k / m", () => {
    expect(num("$10.7M")).toBe(10_700_000);
    expect(num("19,685")).toBe(19685);
    expect(num("$8,192,303 YTD")).toBe(8_192_303);
    expect(num("12k")).toBe(12000);
    expect(num("77%")).toBe(77);
    expect(num("12 months")).toBe(12);
    expect(num("—")).toBeNull();
    expect(num(undefined)).toBeNull();
  });
  it("pctOf, latestQ, rockScore, fmtDate", () => {
    expect(pctOf("$5M", "$10M")).toBe(50);
    expect(pctOf("5", "0")).toBeNull();
    expect(pctOf("", "10")).toBeNull();
    expect(latestQ({ q: { "1": "a", "2": "b", "3": " ", "4": "" } })).toEqual({ n: 2, v: "b" });
    expect(latestQ({ q: { "1": "", "2": "", "3": "", "4": "" } })).toBeNull();
    expect(rockScore([{ status: "done" }, { status: "on" }, { status: "done" }])).toEqual({ n: 3, d: 2, pct: 67 });
    expect(rockScore([])).toEqual({ n: 0, d: 0, pct: 0 });
    expect(fmtDate("2026-10-27")).toBe("10/27/26");
    expect(fmtDate("Oct 1")).toBe("Oct 1");
  });
  it("fmtLike writes a number like the target is written", () => {
    expect(fmtLike(1_250_000, "$3M")).toBe("$1.25M");
    expect(fmtLike(12_500_000, "$30M")).toBe("$12.5M");
    expect(fmtLike(1500, "20k")).toBe("1.5k");
    expect(fmtLike(3.5, "40%")).toBe("3.5%");
    expect(fmtLike(1234, "40")).toBe("1,234");
  });
});

describe("reading an export", () => {
  it("keeps every valid item, drops malformed ones, sorts quarters and rocks by order", () => {
    const d = readTrackerV2(EXAMPLE_EXPORT);
    expect(d.quarters.map((q) => q.id)).toEqual(["2026-Q2", "2026-Q3"]);
    expect(d.rocks).toHaveLength(4);
    expect(d.goals[0].checkins).toEqual({ "2026-Q1": { status: "on", note: "ok" } });
    expect(d.years.map((y) => y.year)).toEqual([2025, 2026]);
    expect(d.years[1].measurables[0]).toMatchObject({ label: "Example revenue", target: "$1.2M", q: { "1": "$0.3M YTD", "2": "$0.6M YTD", "3": "", "4": "" }, goal: null, note: "" });
    expect(d.teamhealth[0].behaviors[0]).toMatchObject({ comp: "trust", n: 1, owners: "Pat Example", score: 2 });
    expect(d.plan.threeyear.looksLike[0]).toMatchObject({ text: "Example picture", status: "on" });
    expect(d.plan.reference.people[0]).toMatchObject({ name: "Pat Example", cv: 3, perf: 2, pot: 3, ra: 3 });
    expect(readTrackerV2(null).rocks).toEqual([]);
    // An older (first-shape) document reads as empty, not as an error.
    expect(readTrackerV2({ measurables: [{ name: "x" }], pulses: [] }).years).toEqual([]);
  });

  it("the import preview counts each part, warns about what it drops, and keeps plan.core aside", () => {
    const p = parseExport({ ...EXAMPLE_EXPORT, extra: 1 });
    if ("error" in p) throw new Error(p.error);
    expect(p.counts.find((c) => c.label === "Rocks")?.count).toBe(4);
    expect(p.counts.find((c) => c.label === "Team Health behaviours")?.count).toBe(1);
    expect(p.warnings).toContain("1 of 5 rocks could not be read and will be left out.");
    expect(p.warnings.some((w) => w.includes("extra"))).toBe(true);
    expect(p.core).toEqual({ vision: "Example vision" });
    expect(parseExport([1, 2])).toEqual({ error: expect.stringMatching(/not a JSON object/) });
    expect(parseExport({ hello: 1 })).toEqual({ error: expect.stringMatching(/none of its parts/) });
  });
});

describe("views", () => {
  const d = readTrackerV2(EXAMPLE_EXPORT);
  it("rocks: company first, then each owner by name, each by order; the quarter's score; the trend", () => {
    const g = rockGroups(d.rocks, "2026-Q3");
    expect(g.map((x) => [x.title, x.rocks.map((r: TRock) => r.title)])).toEqual([
      ["Company Rocks", ["Example company rock"]],
      ["Pat Example", ["Example rock A", "Example rock B"]],
    ]);
    expect(rockTrend(d).map((t) => [t.quarter.id, t.d, t.n, t.pct])).toEqual([
      ["2026-Q3", 1, 3, 33],
      ["2026-Q2", 1, 1, 100],
    ]);
  });
  it("default quarter and year come from the settings", () => {
    expect(defaultQuarter(d, "2026-11-02")).toBe("2026-Q3");
    expect(defaultYear(d, "2026-11-02")).toBe(2026);
    const empty = readTrackerV2({});
    expect(defaultQuarter(empty, "2026-11-02")).toBe("2026-Q4");
    expect(defaultYear(empty, "2026-11-02")).toBe(2026);
  });
  it("pace: a YTD reading counts from zero, any other from the baseline; within ±5 points is on pace", () => {
    // $0.6M of $1.2M at the end of Q2 (50% of the year): on pace.
    expect(paceOf(d.years[1].measurables[0])).toMatchObject({ status: "on", label: "On pace" });
    // 120 from 100 toward 200 is 20% of the way at the end of Q1 (25%): 5 points behind, the edge of "behind".
    expect(paceOf(d.years[1].measurables[1])).toMatchObject({ status: "behind", pts: -5, label: "Behind by 5 pts" });
    expect(paceOf({ q: { "1": "190", "2": "", "3": "", "4": "" }, baseline: "100", target: "200" })).toMatchObject({ status: "ahead", label: "Ahead by 65 pts" });
    expect(paceOf({ q: { "1": "", "2": "", "3": "", "4": "" }, baseline: "1", target: "2" })).toBeNull();
    expect(paceOf({ q: { "1": "5", "2": "", "3": "", "4": "" }, baseline: "", target: "10" })).toBeNull();
  });
  it("glide path: three waypoints to the future date's year; ahead / behind / on the path / judge YTD at year end", () => {
    expect(glideYears("Dec 31, 2028", 2026)).toEqual({ startY: 2025, endY: 2028, years: [2026, 2027, 2028] });
    expect(glideYears("", 2026).endY).toBe(2028);
    const m = d.plan.threeyear.measurables[0];
    const row = glideRow(m, "Dec 31, 2028", 2026);
    expect(row.waypoints.map((w) => w.value)).toEqual([20, 30, 40]);
    expect(row.need).toBe(20);
    expect(row).toMatchObject({ kind: "ahead", verdict: "ahead by 1" });
    expect(glideRow({ ...m, actual: "20.2" }, "2028", 2026)).toMatchObject({ kind: "on", verdict: "on the path" });
    expect(glideRow({ ...m, actual: "15" }, "2028", 2026)).toMatchObject({ kind: "behind", verdict: "behind by 5" });
    expect(glideRow({ ...m, baseline: "$1M", target: "$4M", actual: "$1.5M" }, "2028", 2026)).toMatchObject({ verdict: "behind by $500k".replace("$500k", "$0.5M") });
    expect(glideRow({ ...m, actual: "$5M YTD" }, "2028", 2026)).toMatchObject({ kind: "ytd", verdict: "year-to-date, judge at year end" });
    expect(glideRow(m, "2028", 2030)).toMatchObject({ need: null, kind: "none" });
  });
  it("bridges to the first tracker shape for the views not yet rebuilt", () => {
    const l = legacyView(d, "2026-11-02");
    expect(l.measurables.map((m) => [m.name, m.kind, m.unit, m.annualTarget, m.actuals.Q2?.value])).toEqual([
      ["Example revenue", "ytd", "currency", 1_200_000, 600_000],
      ["Example count", "level", "number", 200, undefined],
    ]);
    expect(l.pulses[0]).toMatchObject({ date: "2026-10-15", facilitatorNotes: "Example note", scores: { trust: 3.8 } });
    expect(l.pulses[0].behaviors[0]).toMatchObject({ text: "Example behaviour", owner: "Pat Example", score: 2 });
  });
});
