/**
 * SYNTHETIC meetings for local browser checks and tests. Nothing here is company data.
 * Only used when MEETINGS_DATA_SOURCE=fixture and the deployment is not production,
 * so a browser check can edit and save without touching the real database.
 */
import type { LoadedMeeting, MeetingInfo, RecapRow } from "./types";

export const FIXTURE_MEETINGS: MeetingInfo[] = [
  { key: "leadership", name: "Leadership L10", team: "Executive Team", cadence: "Mondays · 90 min", description: "Vision, scorecard, rocks, and top-priority issues for the leadership team." },
  { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", cadence: "Tuesdays · 90 min", description: "STC district operations, staffing, and regional priorities." },
  { key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", cadence: "Tuesdays · 90 min", description: "BCS district operations, staffing, and regional priorities." },
  { key: "bcs-gm", name: "BCS GM L10", team: "BCS General Managers", cadence: "Wednesdays · 60 min", description: "BCS GM-level performance, escalations, and store priorities." },
  { key: "maintenance", name: "Maintenance L10", team: "Maintenance Crew", cadence: "Thursdays · 60 min", description: "Preventive maintenance, work orders, and equipment health." },
];

const weeks = (n: number, from: number) => Array.from({ length: n }, (_, i) => Math.round((from + i * 0.7) * 100) / 100);

export function fixtureDoc(key: string): Record<string, unknown> | null {
  if (key !== "leadership") return null; // every other meeting opens empty, like a meeting with nothing saved
  return {
    weekEndings: ["10/04/2026", "10/11/2026", "10/18/2026", "10/25/2026"],
    weekCount: 4,
    scorecard: [
      { id: "s1", metric: "Sample revenue comp", owner: "Pat Example", goal: "≥ 5%", goalValue: 5, higherIsBetter: true, format: "percent", weeks: [...weeks(3, 2), null] },
      { id: "s2", metric: "Sample labor %", owner: "Sam Sample", goal: "≈ 18%", goalValue: 18, higherIsBetter: false, bidirectional: true, format: "percent", weeks: weeks(4, 16) },
      { id: "s3", metric: "Sample average ticket", owner: "Pat Example", goal: "> $14", goalValue: 14, higherIsBetter: true, format: "currency", weeks: [13.1, 14.9, -1, 15.25] },
    ],
    rocks: [
      { id: "k1", title: "Sample company rock", owner: "Company", lead: "Curt Bowen", status: "on-track", dueDate: "2026-12-31", notes: "A note", milestones: [{ id: "m1", text: "First step", done: true, dueDate: "2026-11-15" }, { id: "m2", text: "Second step", done: false }] },
      { id: "k2", title: "Sample rock for Marissa", owner: "Marissa Lempka", status: "off-track", milestones: [] },
      { id: "k3", title: "Sample archived rock", owner: "Curt Bowen", status: "done", archived: true, milestones: [] },
    ],
    headlines: [{ id: "h1", kind: "customer", text: "Sample customer headline", author: "Pat Example" }],
    todos: [],
    issues: [
      { id: "i1", title: "Sample open issue one", notes: "Some notes", resolved: false, addedBy: "Curt" },
      { id: "i2", title: "Sample open issue two", notes: "", resolved: false, addedBy: "Marissa", rank: 1 },
      { id: "i3", title: "Sample solved issue", notes: "", resolved: true, addedBy: "Maddie", files: [{ name: "sample.pdf", path: "leadership/i3/sample.pdf", size: 1024, uploadedBy: "Maddie" }] },
    ],
    attendees: [{ id: "a1", name: "Curt Bowen", role: "Visionary", shared: false, rating: null }],
    cascade: "",
    vto: { purpose: "Sample purpose", coreValues: [{ id: "c1", name: "Sample value", desc: "What it means" }], threeYear: [{ id: "t1", text: "Sample three-year goal" }] },
    seats: [],
  };
}

type Store = { meetings: Map<string, LoadedMeeting>; recaps: RecapRow[] };
const g = globalThis as unknown as { __meetingsFixtureStore?: Store };

export function fixtureStore(): Store {
  if (!g.__meetingsFixtureStore) {
    const meetings = new Map<string, LoadedMeeting>();
    const doc = fixtureDoc("leadership");
    if (doc) meetings.set("leadership", { version: 1, updatedAt: "2026-10-28T12:00:00Z", doc });
    const recaps: RecapRow[] = [
      { id: "r1", meeting_key: "leadership", session_id: "2026-10-26T14:00:00.000Z", held_at: "2026-10-26T16:00:00Z", rating_avg: 9, attendee_count: 2, duration_seconds: 5400, cascade: "Sample cascade message", attendees: [{ name: "Pat Example", rating: 9 }, { name: "Sam Sample", rating: 9 }], open_todos: [{ text: "Sample open to-do", owner: "Pat Example", due: "Next wk" }], resolved_issues: ["Sample solved issue"] },
    ];
    g.__meetingsFixtureStore = { meetings, recaps };
  }
  return g.__meetingsFixtureStore;
}
