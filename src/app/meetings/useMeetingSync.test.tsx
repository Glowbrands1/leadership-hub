import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import { sameJson } from "@/lib/meetings/merge";
import type { LoadedMeeting, MeetingDoc } from "@/lib/meetings/types";
import { useMeetingSync, type LoadFn, type SaveFn } from "./useMeetingSync";

// Synthetic data only.
const base = () => ({
  issues: [
    { id: "i1", title: "First issue", notes: "", resolved: false },
    { id: "i2", title: "Second issue", notes: "", resolved: false },
  ],
});
const loaded = (version: number, doc: Record<string, unknown>): LoadedMeeting => ({ version, updatedAt: null, doc });
const ok = (version: number): SaveOutcome => ({ ok: true, version, updatedAt: "2026-11-17T00:00:00Z" });
const issues = (d: MeetingDoc) => d.issues;

describe("useMeetingSync", () => {
  // A phone following the Leadership L10 (17 Nov 2026): after "Use their version" the screen stopped following the
  // meeting and every later tap clashed again, so the choice had to be made over and over.
  it("after 'Use their version', saves my other changes and goes back to following the meeting", async () => {
    // They removed i1 while I wrote notes on it, and I also wrote notes on i2 (no clash there).
    const theirs = { issues: [base().issues[1]] };
    const save = vi.fn<SaveFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) }).mockResolvedValue(ok(5));
    const later = { issues: [{ ...base().issues[1], notes: "mine", title: "Renamed by the leader" }] };
    const load = vi.fn<LoadFn>().mockResolvedValue({ ok: true, loaded: loaded(6, later) });
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, load, debounceMs: 0, pollMs: 20 }));

    act(() => result.current.edit((d) => ({ ...d, issues: issues(d).map((i) => ({ ...i, notes: i.id === "i1" ? "gone" : "mine" })) })));
    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    expect(result.current.conflict!.places[0]).toMatch(/someone else removed it, you changed it/);

    act(() => result.current.resolveConflict("theirs"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1]).toBe(4); // on top of their version
    expect(issues(save.mock.calls[1][2] as MeetingDoc)).toEqual([{ ...base().issues[1], notes: "mine" }]);

    // Back in step: the next change from the room shows up without any choice to make.
    await waitFor(() => expect(issues(result.current.doc)[0].title).toBe("Renamed by the leader"));
    expect(result.current.conflict).toBeNull();
    expect(result.current.status.kind).toBe("saved");
  });

  it("'Use their version' with nothing else of mine changed does not save", async () => {
    const theirs = { issues: [base().issues[1]] };
    const save = vi.fn<SaveFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) }).mockResolvedValue(ok(5));
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, debounceMs: 0, pollMs: 0 }));
    act(() => result.current.edit((d) => ({ ...d, issues: issues(d).map((i) => (i.id === "i1" ? { ...i, notes: "gone" } : i)) })));
    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    act(() => result.current.resolveConflict("theirs"));
    await new Promise((r) => setTimeout(r, 30));
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status.kind).toBe("saved");
  });
});

describe("sameJson", () => {
  it("ignores the order of keys but not the order of list items", () => {
    expect(sameJson({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});
