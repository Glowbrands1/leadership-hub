import { describe, expect, it } from "vitest";
import { companyPageHasData, NOT_TRACKED, contents, trackerGoals, recapsSection, reportSections, goalsSection, issuesSection, metricsSection, planSection, quarterLabel, reportDate, seatTree } from "./report";
import type { Issue, Rock, ScorecardRow } from "./types";
import { readTrackerV2 } from "@/lib/tracker/v2";
import { EXAMPLE_EXPORT } from "@/lib/tracker/example.test-data";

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

  // Pau, 7 Dec 2026 ("these are set up by location, we wouldnt need the DM name"): the printed report of a store
  // scorecard was one table headed by the DM's name. Now one table per store, District first, as on the page.
  it("metrics on a store scorecard: one table per store, District first, never the DM's name", () => {
    const row = (metric: string, owner = "Avery Quill"): ScorecardRow => ({ id: metric, metric, owner, goal: "≥ 1", goalValue: 1, higherIsBetter: true, format: "number", weeks: [2] });
    const sd = metricsSection({ weekEndings: ["11/01/2026"], scorecard: [row("Birch Road · PPTA"), row("District PTA"), row("alder street ·PPTA"), row("Alder Street · Club Close")] }, 13, { mode: "metric", people: ["Avery Quill"] });
    expect(sd.owners.map((o) => [o.owner, o.rows.map((r) => r.metric)])).toEqual([
      ["District", ["District PTA"]],
      ["Alder Street", ["PPTA", "Club Close"]],
      ["Birch Road", ["PPTA"]],
    ]);
    expect(JSON.stringify(sd)).not.toMatch(/Avery Quill/);
    const gm = metricsSection({ weekEndings: ["11/01/2026"], scorecard: [row("S - AOV", "Store South"), row("District AOV"), row("N - AOV", "Store North")] }, 13, { mode: "owner", people: ["Avery Quill"] });
    expect(gm.owners.map((o) => o.owner)).toEqual(["Avery Quill", "Store North", "Store South"]);
  });

  it("recaps: this meeting's, newest first, with rating, solved, open to-dos and the auto-saved mark", () => {
    const base = { meeting_key: "stc-dm", session_id: "s", attendee_count: 2, attendees: [], cascade: null, open_todos: [], resolved_issues: [] };
    const lines = recapsSection([
      { ...base, id: "a", held_at: "2026-10-19T14:00:00Z", rating_avg: 8.25, duration_seconds: 5400, resolved_issues: ["x"] },
      { ...base, id: "b", held_at: "2026-10-26T14:00:00Z", rating_avg: null, duration_seconds: 600, cascade: " Tell the stores ", open_todos: [{ text: "t" }], auto_saved: true },
    ]);
    expect(lines.map((l) => l.id)).toEqual(["b", "a"]);
    expect(lines[0]).toMatchObject({ rating: "—", solved: 0, openTodos: 1, cascade: "Tell the stores", autoSaved: true });
    expect(lines[1]).toMatchObject({ rating: "8.3", solved: 1, autoSaved: false });
    expect(recapsSection([])).toEqual([]);
  });

  it("every meeting gets its own sections; the company placeholders are in the Leadership report only", () => {
    const own = ["Goals", "Business Plan", "Organizational Chart", "Issues", "Metrics", "Meeting Recaps"];
    expect(reportSections("leadership").map((s) => s.title)).toEqual([...own, "Quarterly Tracker", "Annual Goals & Measurables", "3-Year Glide Path", "Team Health", "Long-term Issues", "People & Seats", "Marketing by Brand"]);
    for (const key of ["maintenance"]) expect(reportSections(key).map((s) => s.title)).toEqual(own);
    // 17 Nov 2026: the BCS GM L10 and the STC SD L10s have no Reference and no rocks, so no Goals page either.
    for (const key of ["bcs-gm", "stc-sd-one"]) expect(reportSections(key).map((s) => s.title)).toEqual(["Issues", "Metrics", "Meeting Recaps"]);
    // Changed on purpose: the STC DM L10 (13 Nov 2026) and the BCS DM L10 (15 Nov 2026, owner's decision) have no
    // Reference, so their reports have no Business Plan or org chart.
    for (const key of ["stc-dm", "bcs-dm"]) expect(reportSections(key).map((s) => s.title)).toEqual(["Goals", "Issues", "Metrics", "Meeting Recaps"]);
    // 22 Dec 2026: no scorecard, no Metrics page.
    expect(reportSections("ai-simply-done").map((s) => s.title)).toEqual(["Issues", "Meeting Recaps"]);
    expect(reportSections("hr").map((s) => s.title)).toEqual(["Goals", "Issues", "Meeting Recaps"]);
    expect(NOT_TRACKED.every((t) => t.what.length > 10)).toBe(true);
    expect(contents("leadership").map((c) => c.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(contents("maintenance").map((c) => c.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("company pages from the Quarterly Tracker", () => {
  const empty = readTrackerV2(null);
  const full = readTrackerV2(EXAMPLE_EXPORT);
  const vto = { brands: [{ id: "b", brand: "Example Brand", target: "", differentiators: [], process: "", guarantee: "" }] };
  it("each page has data only when the tracker (or, for Marketing by Brand, the Business Plan) gives it", () => {
    for (const t of NOT_TRACKED) expect(companyPageHasData(t.id, full, vto)).toBe(true);
    for (const t of NOT_TRACKED) expect(companyPageHasData(t.id, empty, {})).toBe(false);
    expect(companyPageHasData("marketing-by-brand", full, { brands: [{ ...vto.brands[0], brand: " " }] })).toBe(false);
  });
  it("the Goals page from the tracker's rocks for a quarter: company first, then each owner, with the quarter's score", () => {
    const g = trackerGoals(full, "2026-Q3")!;
    expect(g.company.map((r) => [r.title, r.owner, r.status])).toEqual([["Example company rock", "Company", "Done"]]);
    expect(g.people.map((p) => [p.name, p.initials, p.rocks.map((r) => r.status)])).toEqual([["Pat Example", "PE", ["Not started", "Off track"]]]);
    expect([g.done, g.total, g.pct]).toEqual([1, 3, 33]);
    expect(trackerGoals(full, "2027-Q1")).toBeNull();
  });
});
