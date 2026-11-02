import { describe, expect, it } from "vitest";
import type { Rock } from "@/lib/meetings/types";
import { formatMeasure, latestPulse, newPulse, overallPct, signed, type Pulse, glideLabel, glidePath, latestActual, newMeasurable, pace, pctOfGoal, readTracker, rocksByQuarter, yearShare, type Measurable } from "./tracker";

// Synthetic values only ("Example measurable A"); no company figures.
const m = (over: Partial<Measurable>): Measurable => ({ ...newMeasurable("m1", 2026), name: "Example measurable A", ...over });

describe("readTracker", () => {
  it("keeps good fields, drops bad ones, and defaults the rock standard to 80%", () => {
    const d = readTracker({
      other: "kept",
      rockStandardPct: 120,
      measurables: [
        { id: "a", name: "Example measurable A", unit: "currency", kind: "ytd", higherIsBetter: false, baseline: 5, year: 2026, annualTarget: "10", actuals: { Q1: { value: 3, asOf: "2026-03-31" }, Q2: { value: "x", asOf: "nope" }, Q5: { value: 1 } } },
        "junk",
        { name: "No id", unit: "weird", kind: "weird" },
      ],
    });
    expect(d.other).toBe("kept");
    expect(d.rockStandardPct).toBe(80);
    expect(d.measurables).toHaveLength(2);
    expect(d.measurables[0]).toMatchObject({ id: "a", unit: "currency", kind: "ytd", higherIsBetter: false, baseline: 5, annualTarget: null, actuals: { Q1: { value: 3, asOf: "2026-03-31" } } });
    expect(d.measurables[0].actuals.Q2).toBeUndefined();
    expect(d.measurables[1]).toMatchObject({ id: "m3", unit: "number", kind: "level", higherIsBetter: true });
    expect(readTracker(null)).toEqual({ measurables: [], pulses: [], rockStandardPct: 80 });
    expect(readTracker({ rockStandardPct: 75 }).rockStandardPct).toBe(75);
  });
});

describe("numbers", () => {
  it("formats by unit", () => {
    expect(formatMeasure(1250, "currency")).toBe("$1,250");
    expect(formatMeasure(12.54, "percent")).toBe("12.5%");
    expect(formatMeasure(-3, "number")).toBe("−3");
    expect(formatMeasure(null, "number")).toBe("");
  });

  it("the latest actual is the last quarter with a value", () => {
    expect(latestActual(m({ actuals: { Q1: { value: 1, asOf: "2026-03-31" }, Q2: { value: null, asOf: "2026-06-30" } } }))).toEqual({ quarter: "Q1", value: 1, asOf: "2026-03-31" });
    expect(latestActual(m({}))).toBeNull();
  });

  it("share of the year passed at the as-of date", () => {
    expect(yearShare("2026-12-31", 2026)).toBe(1);
    expect(yearShare("2026-06-30", 2026)).toBeCloseTo(181 / 365, 5);
    expect(yearShare("2025-12-31", 2026)).toBe(0);
    expect(yearShare("", 2026)).toBeNull();
    expect(yearShare("2026-06-30", null)).toBeNull();
  });

  it("% of goal, inverted when lower is better", () => {
    const q = { Q2: { value: 50, asOf: "2026-06-30" } };
    expect(pctOfGoal(m({ annualTarget: 200, actuals: q }))).toBe(0.25);
    expect(pctOfGoal(m({ annualTarget: 25, higherIsBetter: false, actuals: q }))).toBe(0.5);
    expect(pctOfGoal(m({ actuals: q }))).toBeNull();
    expect(pctOfGoal(m({ annualTarget: 0, actuals: q }))).toBeNull();
  });
});

describe("pace chip", () => {
  const mid = "2026-07-01"; // just over half the year
  it("ytd: progress toward the year's target against the share of the year passed", () => {
    expect(pace(m({ kind: "ytd", annualTarget: 100, actuals: { Q2: { value: 50, asOf: mid } } }))?.status).toBe("on");
    expect(pace(m({ kind: "ytd", annualTarget: 100, actuals: { Q2: { value: 70, asOf: mid } } }))?.status).toBe("ahead");
    expect(pace(m({ kind: "ytd", annualTarget: 100, actuals: { Q2: { value: 30, asOf: mid } } }))?.status).toBe("behind");
    // Lower is better (a cost): spending less than the year's share is ahead.
    expect(pace(m({ kind: "ytd", higherIsBetter: false, annualTarget: 100, actuals: { Q2: { value: 30, asOf: mid } } }))?.status).toBe("ahead");
  });

  it("level: the share of the way from the baseline to the target", () => {
    const base = { kind: "level" as const, baseline: 10, annualTarget: 20 };
    expect(pace(m({ ...base, actuals: { Q2: { value: 15, asOf: mid } } }))?.status).toBe("on");
    expect(pace(m({ ...base, actuals: { Q2: { value: 11, asOf: mid } } }))?.status).toBe("behind");
    // Going down toward a lower target works the same way.
    expect(pace(m({ kind: "level", higherIsBetter: false, baseline: 20, annualTarget: 10, actuals: { Q2: { value: 12, asOf: mid } } }))?.status).toBe("ahead");
    expect(pace(m({ kind: "level", annualTarget: 20, actuals: { Q2: { value: 15, asOf: mid } } }))).toBeNull(); // no baseline
  });

  it("no chip without a target, an actual or an as-of date", () => {
    expect(pace(m({ kind: "ytd", actuals: { Q2: { value: 5, asOf: mid } } }))).toBeNull();
    expect(pace(m({ kind: "ytd", annualTarget: 10 }))).toBeNull();
    expect(pace(m({ kind: "ytd", annualTarget: 10, actuals: { Q2: { value: 5, asOf: "" } } }))).toBeNull();
  });
});

describe("rocks by quarter", () => {
  const rock = (over: Partial<Rock>): Rock => ({ id: "r", title: "Example rock", owner: "Pat Example", status: "on-track", milestones: [], ...over });
  it("groups by due-date quarter, newest first, counts archived rocks and company rocks, and checks the standard", () => {
    const rows = rocksByQuarter(
      [
        rock({ dueDate: "2026-12-31", status: "done" }),
        rock({ dueDate: "2026-11-15", owner: "Company", status: "done" }),
        rock({ dueDate: "2026-10-01", owner: "Company" }),
        rock({ dueDate: "2026-09-30", status: "done", archived: true }),
        rock({}),
      ],
      80,
    );
    expect(rows.map((r) => [r.label, r.done, r.total, r.companyDone, r.companyTotal, r.pct, r.meetsStandard])).toEqual([
      ["Q4 2026", 2, 3, 1, 2, 67, false],
      ["Q3 2026", 1, 1, 0, 0, 100, true],
      ["No due date", 0, 1, 0, 0, 0, false],
    ]);
    expect(rocksByQuarter([], 80)).toEqual([]);
  });
});

describe("3-year glide path", () => {
  const base = { baselineYear: 2025, baseline: 100, year: 2026, longTargetYear: 2028, longTarget: 400 };
  it("waypoints are a straight line from the baseline to the long-term target", () => {
    const g = glidePath(m(base))!;
    expect(g.waypoints).toEqual([
      { year: 2026, value: 200 },
      { year: 2027, value: 300 },
      { year: 2028, value: 400 },
    ]);
    expect(g.check).toBeNull(); // no actual yet
  });

  it("level: compares the latest actual with the line at its as-of date", () => {
    // End of 2026: the line is at 200.
    const on = glidePath(m({ ...base, kind: "level", actuals: { Q4: { value: 210, asOf: "2026-12-31" } } }))!.check!;
    expect(on).toMatchObject({ expected: 200, gap: 10, onPath: true });
    expect(glideLabel(on, "number")).toBe("On the path");
    const behind = glidePath(m({ ...base, kind: "level", unit: "currency", actuals: { Q4: { value: 150, asOf: "2026-12-31" } } }))!.check!;
    expect(behind.onPath).toBe(false);
    expect(glideLabel(behind, "currency")).toBe("Behind by $50");
  });

  it("ytd: expects the year's share of this year's waypoint by the as-of date", () => {
    const c = glidePath(m({ ...base, kind: "ytd", actuals: { Q4: { value: 190, asOf: "2026-12-31" } } }))!.check!;
    expect(c).toMatchObject({ expected: 200, gap: -10, onPath: false });
  });

  it("lower is better: being under the line is on the path", () => {
    const c = glidePath(m({ ...base, baseline: 400, longTarget: 100, higherIsBetter: false, kind: "level", actuals: { Q4: { value: 250, asOf: "2026-12-31" } } }))!.check!;
    expect(c).toMatchObject({ expected: 300, onPath: true });
  });

  it("no path without a baseline, a long-term target, or a later long-term year", () => {
    expect(glidePath(m({ ...base, baseline: null }))).toBeNull();
    expect(glidePath(m({ ...base, longTarget: null }))).toBeNull();
    expect(glidePath(m({ ...base, longTargetYear: 2025 }))).toBeNull();
    // An actual outside the path's years is not checked.
    expect(glidePath(m({ ...base, year: 2030, actuals: { Q1: { value: 1, asOf: "2030-03-31" } } }))!.check).toBeNull();
  });
});

describe("Team Health", () => {
  const pulse = (id: string, date: string, scores: Partial<Pulse["scores"]>, behaviors: Pulse["behaviors"] = []): Pulse => ({ ...newPulse(id, date), scores: { ...newPulse(id, date).scores, ...scores }, behaviors });

  it("reads pulses: scores outside 1-5 and bad dates are dropped", () => {
    const d = readTracker({ pulses: [{ id: "p", date: "2026-10-01", scores: { trust: 4.2, conflict: 9, results: "3" }, behaviors: [{ text: "Example behavior", score: 2.1, owner: "Pat Example", note: "n" }, 7], facilitatorNotes: "x" }, { date: "nope" }] });
    expect(d.pulses[0].scores).toEqual({ trust: 4.2, conflict: null, commitment: null, accountability: null, results: null });
    expect(d.pulses[0].behaviors).toEqual([{ id: "b1", text: "Example behavior", score: 2.1, owner: "Pat Example", note: "n" }]);
    expect(d.pulses[1]).toMatchObject({ id: "p2", date: "" });
  });

  it("overall % is the mean of the scored competencies over 5", () => {
    expect(overallPct(pulse("a", "2026-10-01", { trust: 4, conflict: 3, commitment: 4, accountability: 3, results: 4 }))).toBe(72);
    expect(overallPct(pulse("a", "2026-10-01", { trust: 5 }))).toBe(100);
    expect(overallPct(pulse("a", "2026-10-01", {}))).toBeNull();
  });

  it("the latest pulse with its change vs the previous one, and the lowest-scoring behaviors first", () => {
    const s = latestPulse([
      pulse("old", "2026-07-01", { trust: 3, conflict: 3, commitment: 3, accountability: 3, results: 3 }),
      pulse("new", "2026-10-01", { trust: 3.5, conflict: 2.8, commitment: 3, accountability: null, results: 3 }, [
        { id: "x", text: "Example behavior high", score: 4, owner: "", note: "" },
        { id: "y", text: "Example behavior low", score: 2, owner: "Pat Example", note: "Work on it" },
        { id: "z", text: "Unscored", score: null, owner: "", note: "" },
      ]),
    ])!;
    expect(s.pulse.id).toBe("new");
    expect(s.previousDate).toBe("2026-07-01");
    expect(s.changes).toEqual({ trust: 0.5, conflict: -0.2, commitment: 0, accountability: null, results: 0 });
    expect(s.overall).toBe(62); // (3.5 + 2.8 + 3 + 3) / 4 / 5
    expect(s.overallChange).toBe(2);
    expect(s.lowest.map((b) => b.text)).toEqual(["Example behavior low", "Example behavior high"]);
    expect(latestPulse([])).toBeNull();
    expect(latestPulse([pulse("only", "2026-10-01", { trust: 4 })])!.overallChange).toBeNull();
  });

  it("signed changes", () => {
    expect([signed(0.5), signed(-0.2), signed(0), signed(3, " pts")]).toEqual(["+0.5", "−0.2", "±0", "+3 pts"]);
  });
});
