/* Test data only. */
// Synthetic data only, in the shape of the Quarterly Tracker app's export ("Example …" values).
export const EXAMPLE_EXPORT = {
  settings: { currentQuarter: "2026-Q3", year: 2026 },
  quarters: [
    { id: "2026-Q2", label: "Q2 2026", meetingDate: "2026-07-01", notes: "", order: 1, period: "Apr–Jun", year: 2026 },
    { id: "2026-Q3", label: "Q3 2026", meetingDate: "2026-10-01", notes: "Example quarter note", order: 2, period: "Jul–Sep", year: 2026 },
  ],
  rocks: [
    { id: "r1", company: true, owner: "Example Owner", quarter: "2026-Q3", status: "done", title: "Example company rock", notes: "", order: 1 },
    { id: "r2", company: false, owner: "Pat Example", quarter: "2026-Q3", status: "off", title: "Example rock B", notes: "n", order: 2 },
    { id: "r3", company: false, owner: "Pat Example", quarter: "2026-Q3", status: "hold", title: "Example rock A", notes: "", order: 1 },
    { id: "r4", company: false, owner: "Sam Sample", quarter: "2026-Q2", status: "done", title: "Example older rock", notes: "", order: 1 },
    { id: "bad" },
  ],
  goals: [{ id: "g1", year: 2026, num: 1, owner: "Pat Example", text: "Example goal", notes: "", status: "on", checkins: { "2026-Q1": { status: "on", note: "ok" }, nope: { status: "x" } } }],
  years: [
    { year: 2026, futureDate: "", revenue: "$1.2M", notes: "", measurables: [{ label: "Example revenue", baseline: "$1.0M", target: "$1.2M", q: { "1": "$0.3M YTD", "2": "$0.6M YTD", "3": "", "4": "" } }, { label: "Example count", baseline: "100", target: "200", q: { "1": "120", "2": "", "3": "", "4": "" } }] },
    { year: 2025, futureDate: "", revenue: "", notes: "", measurables: [] },
  ],
  teamhealth: [{ id: "p1", date: "2026-10-15", overall: 72, notes: "Example note", scores: { trust: 3.8, conflict: 3, commitment: 3.6, accountability: 3.1, results: 3.7 }, pcts: { trust: 76, conflict: 60, commitment: 72, accountability: 62, results: 74 }, behaviors: [{ comp: "trust", n: 1, owners: "Pat Example", score: 2, text: "Example behaviour" }] }],
  issues: [{ id: "i1", text: "Example long-term issue", owner: "Sam Sample", quarter: "2026-Q3", added: "2026-08-01", status: "open", notes: "" }],
  plan: {
    threeyear: { futureDate: "Dec 31, 2028", revenue: "$3M", notes: "", measurables: [{ label: "Example locations", baseline: "10", target: "40", actual: "21", asOf: "2026-09-30" }], looksLike: [{ text: "Example picture", status: "on" }] },
    reference: { flywheels: [{ brand: "Example Brand", title: "Example flywheel", stages: [{ name: "Attract", drivers: ["Example driver"] }] }], swott: { date: "2026-01-01", subtitle: "", strengths: ["Example strength"], weaknesses: [], opportunities: [], threats: [], trends: [] }, people: [{ name: "Pat Example", cv: 3, perf: 2, pot: 3, ra: 3, note: "" }], peopleDate: "", peopleNote: "" },
    core: { vision: "Example vision" },
  },
};

