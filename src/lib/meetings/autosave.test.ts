import { describe, expect, it } from "vitest";
import { AUTO_SAVED_LABEL, activeSeconds, autoEndedDoc, autoRecapDecision, mergeEnd, plannedMinutes, wasAutoSaved } from "./autosave";
import { fixtureAutoSave, fixtureEnd, type Store } from "./fixture";
import { emptyTimer } from "./timer";
import type { RecapInput, RecapRow } from "./types";

const H = 60 * 60 * 1000;
const START = Date.parse("2026-11-02T14:00:00.000Z");
const SESSION = new Date(START).toISOString();

/** A meeting started at START that ran with its clock going until `lastSave` (ms after START). */
function ranDoc(extra: Record<string, unknown> = {}) {
  return {
    cascade: "Tell the salons about the promo",
    attendees: [
      { id: "a", name: "Pat Example", role: "CEO", shared: true, rating: 9 },
      { id: "b", name: "Sam Sample", role: "COO", shared: true, rating: 7 },
      { id: "c", name: "Lee Late", role: "CFO", shared: false, rating: null },
    ],
    todos: [
      { id: "t1", text: "Send promo calendar", owner: "Pat", done: false },
      { id: "t2", text: "Done already", owner: "Sam", done: true },
    ],
    issues: [
      { id: "i1", title: "Solved this session", resolved: true, resolvedSession: SESSION },
      { id: "i2", title: "Solved last week", resolved: true, resolvedSession: "prior" },
      { id: "i3", title: "Still open", resolved: false },
    ],
    timer: { ...emptyTimer(), started: true, running: true, startedAt: START, sessionId: SESSION, leader: "u1", leaderLabel: "Pat" },
    ...extra,
  };
}

const LAST_SAVE = START + 80 * 60 * 1000; // last edit 80 minutes into the meeting
const LATER = START + 5 * H; // the scheduled job runs well after a 90-minute meeting

describe("autoRecapDecision", () => {
  it("reads the planned length from the cadence, defaulting to 90 minutes", () => {
    expect(plannedMinutes("Wednesdays · 60 min")).toBe(60);
    expect(plannedMinutes("Mondays · 90 min")).toBe(90);
    expect(plannedMinutes(undefined)).toBe(90);
  });

  it("builds the recap from the saved meeting, counting time only up to the last save", () => {
    const d = autoRecapDecision(ranDoc(), LAST_SAVE, LATER, "Mondays · 90 min");
    expect(d.save).toBe(true);
    if (!d.save) return;
    expect(d.heldAt).toBe(SESSION);
    expect(d.recap).toEqual<RecapInput>({
      sessionId: SESSION,
      cascade: "Tell the salons about the promo",
      ratingAvg: 8,
      durationSeconds: 80 * 60,
      attendees: [
        { name: "Pat Example", rating: 9 },
        { name: "Sam Sample", rating: 7 },
        { name: "Lee Late", rating: null },
      ],
      openTodos: [{ id: "t1", text: "Send promo calendar", owner: "Pat", done: false }],
      resolvedIssues: ["Solved this session"],
    });
    expect(activeSeconds(ranDoc(), LAST_SAVE)).toBe(80 * 60);
  });

  it("never creates a recap for a meeting that was never started", () => {
    expect(autoRecapDecision({ cascade: "", timer: emptyTimer() }, LAST_SAVE, LATER, null)).toEqual({ save: false, reason: "not-started" });
    expect(autoRecapDecision({}, LAST_SAVE, LATER, null)).toEqual({ save: false, reason: "not-started" });
  });

  it("never creates an empty recap for a clock started by accident and left alone", () => {
    // Started, then nothing saved after the first two minutes.
    expect(autoRecapDecision(ranDoc(), START + 2 * 60 * 1000, LATER, null)).toEqual({ save: false, reason: "never-ran" });
  });

  it("leaves ended, still-active and not-yet-over meetings alone", () => {
    expect(autoRecapDecision(ranDoc({ timer: { ...ranDoc().timer, ended: true } }), LAST_SAVE, LATER, null)).toEqual({ save: false, reason: "ended" });
    expect(autoRecapDecision(ranDoc({ timer: { ...ranDoc().timer, sessionId: null } }), LAST_SAVE, LATER, null)).toEqual({ save: false, reason: "no-session" });
    // Someone saved 20 minutes ago: the meeting is still going.
    expect(autoRecapDecision(ranDoc(), LATER - 20 * 60 * 1000, LATER, null)).toEqual({ save: false, reason: "still-active" });
    // Quiet for an hour, but only 2.5 hours after a 90-minute start: within length + grace.
    expect(autoRecapDecision(ranDoc(), START + 60 * 60 * 1000, START + 2.5 * H, null)).toEqual({ save: false, reason: "within-length" });
  });

  it("marks the meeting over and auto-saved", () => {
    const doc = autoEndedDoc(ranDoc(), 4800);
    expect(doc.timer).toMatchObject({ ended: true, running: false, startedAt: null, accum: 4_800_000, autoSaved: true, sessionId: SESSION });
    expect(wasAutoSaved(doc)).toBe(true);
    expect(wasAutoSaved(ranDoc())).toBe(false);
    expect(AUTO_SAVED_LABEL).toBe("Auto-saved: meeting was not ended");
  });
});

describe("one recap per meeting session", () => {
  const rows = (auto: boolean, deleted_at: string | null = null) => [{ meeting_key: "leadership", session_id: SESSION, auto_saved: auto, deleted_at }];
  it("merge rules", () => {
    expect(mergeEnd([], "leadership", SESSION, true)).toEqual({ kind: "created" });
    expect(mergeEnd(rows(false), "leadership", SESSION, true)).toEqual({ kind: "exists" }); // ended on purpose: auto-save changes nothing
    // Changed on purpose by 20270104120000 (Pau, 15 Dec 2026): End -> Resume -> End, the latest End replaces the recap.
    // It was { kind: "exists" } (a second End changed nothing).
    expect(mergeEnd(rows(false), "leadership", SESSION, false)).toEqual({ kind: "replaced", index: 0 });
    expect(mergeEnd(rows(false, "2026-12-01T00:00:00Z"), "leadership", SESSION, false)).toEqual({ kind: "exists" }); // a deleted recap stays deleted
    expect(mergeEnd(rows(true, "2026-12-01T00:00:00Z"), "leadership", SESSION, false)).toEqual({ kind: "exists" });
    expect(mergeEnd(rows(true), "leadership", SESSION, false)).toEqual({ kind: "replaced", index: 0 }); // End after an auto-save
    expect(mergeEnd(rows(true), "leadership", SESSION, true)).toEqual({ kind: "exists" });
    expect(mergeEnd(rows(false), "stc-dm", SESSION, false)).toEqual({ kind: "created" }); // another meeting
  });

  function store(doc: Record<string, unknown>, updatedAt = new Date(LAST_SAVE).toISOString()): Store {
    return { meetings: new Map([["leadership", { version: 4, updatedAt, doc }]]), recaps: [] as RecapRow[], history: new Map(), currentBy: new Map([["leadership", "Pat Example"]]) };
  }
  const manual = (sessionId = SESSION): RecapInput => ({ sessionId, cascade: "Typed at the end", ratingAvg: 10, durationSeconds: 5400, attendees: [{ name: "Pat Example", rating: 10 }], openTodos: [], resolvedIssues: [] });

  it("auto-save, then a manual End: one recap, the person's, no longer marked auto-saved", () => {
    const s = store(ranDoc());
    expect(fixtureAutoSave(s, LATER)).toEqual(["leadership"]);
    expect(s.recaps).toHaveLength(1);
    expect(s.recaps[0]).toMatchObject({ session_id: SESSION, auto_saved: true, held_at: SESSION, duration_seconds: 4800 });
    // The meeting is closed the way a save closes it: a new version, the old one kept in history.
    expect(s.meetings.get("leadership")).toMatchObject({ version: 5 });
    expect(wasAutoSaved(s.meetings.get("leadership")!.doc)).toBe(true);
    expect(s.history.get("leadership")).toHaveLength(1);
    // Running the job again changes nothing.
    expect(fixtureAutoSave(s, LATER + H)).toEqual([]);
    expect(s.recaps).toHaveLength(1);

    expect(fixtureEnd(s, "leadership", manual())).toEqual({ ok: true, created: true, replaced: true });
    expect(s.recaps).toHaveLength(1);
    expect(s.recaps[0]).toMatchObject({ cascade: "Typed at the end", rating_avg: 10, auto_saved: false, held_at: SESSION });
    // Pressing End again: still one recap. Changed on purpose by 20270104120000: the later End replaces it (was created: false).
    expect(fixtureEnd(s, "leadership", manual())).toEqual({ ok: true, created: true, replaced: true });
    expect(s.recaps).toHaveLength(1);
  });

  it("manual End first, then the scheduled job: the job leaves it alone", () => {
    const ended = ranDoc({ timer: { ...ranDoc().timer, ended: true, running: false } });
    const s = store(ended);
    expect(fixtureEnd(s, "leadership", manual())).toEqual({ ok: true, created: true });
    expect(fixtureAutoSave(s, LATER)).toEqual([]);
    expect(s.recaps).toHaveLength(1);
    expect(s.recaps[0].auto_saved).toBe(false);
    expect(s.meetings.get("leadership")).toMatchObject({ version: 4 });
  });

  it("a race where the job's recap lands first for a session someone is ending keeps one recap", () => {
    const s = store(ranDoc());
    fixtureEnd(s, "leadership", manual(), { auto: true });
    fixtureEnd(s, "leadership", manual(), { auto: true });
    expect(s.recaps).toHaveLength(1);
  });

  it("a meeting that was never started gets no recap and is not touched", () => {
    const s = store({ cascade: "", timer: emptyTimer() });
    expect(fixtureAutoSave(s, LATER)).toEqual([]);
    expect(s.recaps).toEqual([]);
    expect(s.meetings.get("leadership")).toMatchObject({ version: 4 });
  });
});
