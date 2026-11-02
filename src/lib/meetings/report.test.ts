import { describe, expect, it } from "vitest";
import { NOT_TRACKED, REPORT_SECTIONS, contents, goalsSection, issuesSection, metricsSection, planSection, quarterLabel, reportDate, seatTree } from "./report";
import type { Issue, Rock, ScorecardRow } from "./types";

const rock = (over: Partial<Rock>): Rock => ({ id: "k", title: "Rock", owner: "Company", status: "on-track", milestones: [], ...over });

describe("quarterly report sections", () => {
  it("dates and quarters", () => {
    expect(quarterLabel(new Date("2026-10-27T12:00:00Z"))).toBe("Q4 2026");
    expect(quarterLabel(new Date("2026-03-31T12:00:00Z"))).toBe("Q1 2026");
    expect(reportDate(new Date("2026-10-27T12:00:00Z"))).toBe("10-27-2026");
  });

  it("goals: company rocks, then rocks per person; done count is individual rocks only; archived are left out", () => {
    const g = goalsSection([
      rock({ id: "c1", title: "Open salon", dueDate: "2026-12-31", milestones: [{ id: "m", text: "a", done: true }, { id: "n", text: "b", done: false }] }),
      rock({ id: "p1", owner: "Curt Bowen", status: "done" }),
      rock({ id: "p2", owner: "Curt Bowen", status: "off-track" }),
      rock({ id: "p3", owner: "Marissa Lempka", status: "done" }),
      rock({ id: "x", owner: "Marissa Lempka", status: "done", archived: true }),
    ]);
    expect(g.company).toEqual([{ id: "c1", title: "Open salon", owner: "Company", due: "2026-12-31", milestones: "1/2 milestones", status: "On track" }]);
    expect(g.people.map((p) => [p.name, p.initials, p.rocks.map((r) => r.status)])).toEqual([
      ["Curt Bowen", "CB", ["Done", "Off track"]],
      ["Marissa Lempka", "ML", ["Done"]],
    ]);
    expect([g.done, g.total]).toEqual([2, 3]);
    expect(goalsSection([])).toEqual({ company: [], people: [], done: 0, total: 0 });
  });

  it("business plan from the VTO, empty fields stay empty (the page prints the placeholder)", () => {
    const p = planSection({ purpose: " Glow ", coreValues: [{ id: "1", name: "Care", desc: "We care" }, { id: "2", name: "", desc: "" }], threeYear: [{ id: "a", text: "30 salons" }, { id: "b", text: " " }] }, [rock({ title: "Company rock" })]);
    expect(p).toMatchObject({ purpose: "Glow", niche: "", tenYear: "", marketing: "", coreValues: [{ name: "Care", desc: "We care" }], threeYear: ["30 salons"], oneYear: [] });
    expect(p.quarterly.map((r) => r.title)).toEqual(["Company rock"]);
    expect(planSection(undefined, [])).toEqual({ coreValues: [], purpose: "", niche: "", tenYear: "", marketing: "", threeYear: [], oneYear: [], quarterly: [] });
  });

  it("accountability chart: a tree from the flat seats, open seats marked, orphans become roots", () => {
    const tree = seatTree([
      { id: "v", title: "Visionary", name: "Curt Bowen", responsibilities: ["Vision"], parentId: null },
      { id: "i", title: "Integrator", name: "", responsibilities: [], parentId: "v" },
      { id: "o", title: "Orphan", name: "Pat", responsibilities: [], parentId: "missing" },
      { bad: true },
    ]);
    expect(tree.map((s) => s.id)).toEqual(["v", "o"]);
    expect(tree[0]).toMatchObject({ initials: "CB", open: false, responsibilities: ["Vision"] });
    expect(tree[0].children[0]).toMatchObject({ id: "i", open: true });
    expect(seatTree(undefined)).toEqual([]);
  });

  it("issues: open ones grouped by who added them; solved at the last L10 from the newest recap", () => {
    const issues: Issue[] = [
      { id: "1", title: "Hiring", notes: "", resolved: false, addedBy: "Curt" },
      { id: "2", title: "Leases", notes: "", resolved: false },
      { id: "3", title: "Done", notes: "", resolved: true, addedBy: "Curt" },
      { id: "4", title: "Bubbles", notes: "", resolved: false, addedBy: "Marissa" },
    ];
    const s = issuesSection(issues, [
      { held_at: "2026-10-19T14:00:00Z", resolved_issues: ["a"] },
      { held_at: "2026-10-26T14:00:00Z", resolved_issues: ["a", "b", "c"] },
    ]);
    expect(s.open).toBe(3);
    expect(s.solvedLast).toBe(3);
    expect(s.groups.map((g) => [g.person, g.titles])).toEqual([
      ["Curt Bowen", ["Hiring"]],
      ["Marissa Lempka", ["Bubbles"]],
      ["Not assigned", ["Leases"]],
    ]);
    expect(issuesSection([], [])).toEqual({ groups: [], open: 0, solvedLast: null });
  });

  it("metrics: the last 13 weeks per owner, with the hub's good/bad tones and a dash for empty weeks", () => {
    const row = (over: Partial<ScorecardRow>): ScorecardRow => ({ id: "r", metric: "Sales", owner: "Curt", goal: "≥ 10", goalValue: 10, higherIsBetter: true, format: "number", weeks: [], ...over });
    const weekEndings = Array.from({ length: 15 }, (_, i) => `10/${String(i + 1).padStart(2, "0")}/2026`);
    const m = metricsSection({
      weekEndings,
      scorecard: [row({ weeks: [...Array(13).fill(1), 12, null] }), row({ metric: "Margin", owner: "Marissa", weeks: [] })],
    });
    expect(m.weeks).toHaveLength(13);
    expect(m.weeks[0]).toBe("10/3");
    expect(m.weeks.at(-1)).toBe("10/15");
    const sales = m.owners[0].rows[0];
    expect(sales.cells.at(-2)).toEqual({ text: "12", tone: "good" });
    expect(sales.cells.at(-1)).toEqual({ text: "—", tone: "empty" });
    expect(sales.cells[0].tone).toBe("bad");
    expect(m.owners.map((o) => o.owner)).toEqual(["Curt", "Marissa"]);
    expect(metricsSection({ weekEndings: [], scorecard: [] })).toEqual({ weeks: [], owners: [] });
  });

  it("lists every section in order, with the untracked ones as placeholders", () => {
    expect(REPORT_SECTIONS.map((s) => s.title)).toEqual([
      "Goals",
      "Business Plan",
      "Organizational Chart",
      "Issues",
      "Metrics",
      "Team Health",
      "Quarterly Tracker",
      "3-Year Glide Path",
      "Annual Goals & Measurables",
      "Marketing by Brand",
    ]);
    expect(NOT_TRACKED.every((t) => t.what.length > 10)).toBe(true);
    expect(contents().map((c) => c.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
