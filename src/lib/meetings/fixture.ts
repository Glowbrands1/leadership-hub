/**
 * SYNTHETIC meetings for local browser checks and tests. Nothing here is company data.
 * Only used when MEETINGS_DATA_SOURCE=fixture and the deployment is not production,
 * so a browser check can edit and save without touching the real database.
 */
import { MEETING_CATALOG, MEETING_KEYS } from "./config";
import { autoEndedDoc, autoRecapDecision, mergeEnd } from "./autosave";
import type { LoadedMeeting, MeetingInfo, RecapInput, RecapRow } from "./types";

export const FIXTURE_MEETINGS: MeetingInfo[] = MEETING_KEYS.map((key) => ({ key, ...MEETING_CATALOG[key] }));

const weeks = (n: number, from: number) => Array.from({ length: n }, (_, i) => Math.round((from + i * 0.7) * 100) / 100);

export function fixtureDoc(key: string): Record<string, unknown> | null {
  if (key !== "leadership") return null; // every other meeting opens empty, like a meeting with nothing saved
  const doc: Record<string, unknown> = {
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
    vto: {
      vision: "Sample vision",
      purpose: "Sample purpose",
      coreValues: [{ id: "c1", name: "Sample value", desc: "What it means" }],
      threeYear: [{ id: "t1", text: "Sample three-year goal" }],
      brands: [{ id: "b1", brand: "Sample Brand", target: "Sample people we serve", differentiators: ["Sample reason one", "Sample reason two", "Sample reason three", "Sample reason four"], process: "Sample process", guarantee: "Sample guarantee" }],
    },
    seats: [],
  };
  // Synthetic Leadership Accountability Chart (what the org chart page's Leadership Team diagram reads).
  return { ...doc, seats: FIXTURE_SEATS };
}

const FIXTURE_SEATS = [
  { id: "s-root", title: "Example Visionary", name: "Pat Example", responsibilities: ["Example duty one", "Example duty two"], parentId: null },
  { id: "s-a", title: "Example Integrator", name: "Sam Sample", responsibilities: ["Example duty three"], parentId: "s-root" },
  { id: "s-b", title: "Example Open Seat", name: "", responsibilities: ["Example duty four"], parentId: "s-root" },
];

/** One replaced version, as the database's history table keeps it. */
export type FixtureHistoryRow = { version: number; savedAt: string; savedByName: string | null; doc: Record<string, unknown> };
export type Store = { meetings: Map<string, LoadedMeeting>; recaps: RecapRow[]; history: Map<string, FixtureHistoryRow[]>; /** Who saved each meeting's current version (null = nobody signed in, as the import was). */ currentBy: Map<string, string | null> };
const g = globalThis as unknown as { __meetingsFixtureStore?: Store };

export function fixtureStore(): Store {
  if (!g.__meetingsFixtureStore) {
    const meetings = new Map<string, LoadedMeeting>();
    const doc = fixtureDoc("leadership");
    // Synthetic history: starter data (v1) and an import (v2) written without a person, then a person's edit is the current v3.
    const history = new Map<string, FixtureHistoryRow[]>();
    if (doc) {
      meetings.set("leadership", { version: 3, updatedAt: "2026-10-28T12:00:00Z", doc: { ...doc, _source: { from: "lovable", meeting_key: "leadership" } } });
      history.set("leadership", [
        { version: 1, savedAt: "2026-10-26T15:00:00Z", savedByName: null, doc: { source: "lovable-starter-data", issues: [{ id: "h1", title: "Sample starter issue", resolved: false }], todos: [], rocks: [], scorecard: [], headlines: [], vto: {} } },
        { version: 2, savedAt: "2026-10-27T15:00:00Z", savedByName: null, doc: { ...doc, _source: { from: "lovable", meeting_key: "leadership" }, cascade: "" } },
      ]);
    }
    const recaps: RecapRow[] = [
      { id: "r1", meeting_key: "leadership", session_id: "2026-10-26T14:00:00.000Z", held_at: "2026-10-26T16:00:00Z", rating_avg: 9, attendee_count: 2, duration_seconds: 5400, cascade: "Sample cascade message", attendees: [{ name: "Pat Example", rating: 9 }, { name: "Sam Sample", rating: 9 }], open_todos: [{ text: "Sample open to-do", owner: "Pat Example", due: "Next wk" }], resolved_issues: ["Sample solved issue"] },
    ];
    g.__meetingsFixtureStore = { meetings, recaps, history, currentBy: new Map(doc ? [["leadership", "Pat Example"]] : []) };
  }
  return g.__meetingsFixtureStore;
}

/** Saves one recap in the fixture store, by the same rules as l10_end_meeting (see autosave.ts mergeEnd). */
export function fixtureEnd(store: Pick<Store, "recaps">, key: string, input: RecapInput, opts: { auto?: boolean; heldAt?: string } = {}): { ok: true; created: boolean; replaced?: boolean } {
  const auto = opts.auto ?? false;
  const row: RecapRow = {
    id: `r${store.recaps.length + 1}`,
    meeting_key: key,
    session_id: input.sessionId,
    held_at: opts.heldAt ?? new Date().toISOString(),
    rating_avg: input.ratingAvg,
    attendee_count: input.attendees.length,
    duration_seconds: input.durationSeconds,
    cascade: input.cascade,
    attendees: input.attendees,
    open_todos: input.openTodos as RecapRow["open_todos"],
    resolved_issues: input.resolvedIssues,
    ...(input.notes ? { notes: input.notes } : {}),
    ...(typeof input.todosDone === "number" && typeof input.todosTotal === "number" ? { todos_done: input.todosDone, todos_total: input.todosTotal } : {}),
    auto_saved: auto,
  };
  const merge = mergeEnd(store.recaps, key, input.sessionId, auto);
  if (merge.kind === "exists") return { ok: true, created: false };
  if (merge.kind === "replaced") {
    const old = store.recaps[merge.index];
    // As in the database: replacing an auto-saved recap never undoes a delete.
    store.recaps[merge.index] = { ...row, id: old.id, held_at: old.held_at, ...(old.deleted_at ? { deleted_at: old.deleted_at } : {}) };
    return { ok: true, created: true, replaced: true };
  }
  store.recaps.unshift(row);
  return { ok: true, created: true };
}

/** The scheduled auto-save, for the fixture store: what l10.auto_save_unended_meetings does in the database. */
export function fixtureAutoSave(store: Pick<Store, "meetings" | "recaps" | "history" | "currentBy">, now: number): string[] {
  const saved: string[] = [];
  for (const [key, loaded] of store.meetings) {
    const lastSavedAt = loaded.updatedAt ? Date.parse(loaded.updatedAt) : now;
    const cadence = MEETING_CATALOG[key as keyof typeof MEETING_CATALOG]?.cadence;
    const decision = autoRecapDecision(loaded.doc, lastSavedAt, now, cadence);
    if (!decision.save) continue;
    fixtureEnd(store, key, decision.recap, { auto: true, heldAt: decision.heldAt });
    const updatedAt = new Date(now).toISOString();
    store.history.set(key, [...(store.history.get(key) ?? []), { version: loaded.version, savedAt: loaded.updatedAt ?? updatedAt, savedByName: store.currentBy.get(key) ?? null, doc: loaded.doc }]);
    store.currentBy.set(key, null);
    store.meetings.set(key, { version: loaded.version + 1, updatedAt, doc: autoEndedDoc(loaded.doc, decision.recap.durationSeconds) });
    saved.push(key);
  }
  return saved;
}

/** Soft-deletes a recap in the fixture store, as l10_delete_recap does (the admin check is done by the caller). */
export function fixtureDeleteRecap(store: Pick<Store, "recaps">, id: string, now = new Date()): { ok: true; already: boolean } | { ok: false } {
  const row = store.recaps.find((r) => r.id === id);
  if (!row) return { ok: false };
  if (row.deleted_at) return { ok: true, already: true };
  row.deleted_at = now.toISOString();
  return { ok: true, already: false };
}
