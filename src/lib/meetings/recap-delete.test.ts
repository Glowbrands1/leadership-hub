import { describe, expect, it } from "vitest";
import { fixtureDeleteRecap, fixtureEnd } from "./fixture";
import type { RecapInput, RecapRow } from "./types";

const recap = (over: Partial<RecapRow> = {}): RecapRow => ({
  id: "r1", meeting_key: "leadership", session_id: "S1", held_at: "2026-11-02T14:00:00Z", rating_avg: null, attendee_count: 0,
  duration_seconds: 8, cascade: "", attendees: [], open_todos: [], resolved_issues: [], ...over,
});
const input = (sessionId: string): RecapInput => ({ sessionId, cascade: "Again", ratingAvg: 9, durationSeconds: 60, attendees: [], openTodos: [], resolvedIssues: [] });

describe("recap delete (fixture mirror of l10_delete_recap)", () => {
  it("soft-deletes once; a second delete changes nothing; an unknown id is refused", () => {
    const store = { recaps: [recap(), recap({ id: "r2", session_id: "S2" })] };
    const at = new Date("2026-11-02T18:00:00Z");
    expect(fixtureDeleteRecap(store, "r1", at)).toEqual({ ok: true, already: false });
    expect(store.recaps).toHaveLength(2); // the row stays
    expect(store.recaps[0].deleted_at).toBe("2026-11-02T18:00:00.000Z");
    expect(fixtureDeleteRecap(store, "r1", new Date())).toEqual({ ok: true, already: true });
    expect(store.recaps[0].deleted_at).toBe("2026-11-02T18:00:00.000Z");
    expect(fixtureDeleteRecap(store, "nope")).toEqual({ ok: false });
    expect(store.recaps[1].deleted_at).toBeUndefined();
  });
  it("ending a deleted session again neither adds a recap nor brings it back", () => {
    const store = { recaps: [recap({ deleted_at: "2026-11-02T18:00:00Z" })] };
    expect(fixtureEnd(store, "leadership", input("S1"))).toEqual({ ok: true, created: false });
    expect(store.recaps).toHaveLength(1);
    expect(store.recaps[0]).toMatchObject({ cascade: "", deleted_at: "2026-11-02T18:00:00Z" });
    // Even a deleted auto-saved recap stays deleted when a person ends that session.
    const auto = { recaps: [recap({ auto_saved: true, deleted_at: "2026-11-02T18:00:00Z" })] };
    fixtureEnd(auto, "leadership", input("S1"));
    expect(auto.recaps).toHaveLength(1);
    expect(auto.recaps[0].deleted_at).toBe("2026-11-02T18:00:00Z");
  });
});
