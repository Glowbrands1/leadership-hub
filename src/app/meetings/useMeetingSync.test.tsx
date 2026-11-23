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
  // Changed on purpose 23 Nov 2026 (the owner: anyone can edit at the same time, "no banner"): a clash is never put to the
  // person. It used to wait for "Keep my version" / "Use their version" and froze the page (and dropped anything added
  // meanwhile); now my save lands on top of theirs at once.
  it("a clash (they removed an issue I changed) saves on top of their version without asking, keeping my other changes", async () => {
    const theirs = { issues: [base().issues[1]] };
    const save = vi.fn<SaveFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) }).mockResolvedValue(ok(5));
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, debounceMs: 0, pollMs: 0 }));
    act(() => result.current.edit((d) => ({ ...d, issues: issues(d).map((i) => ({ ...i, notes: i.id === "i1" ? "gone" : "mine" })) })));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1]).toBe(4); // on top of their version
    expect(issues(save.mock.calls[1][2] as MeetingDoc).map((i) => [i.id, i.notes])).toEqual([["i2", "mine"], ["i1", "gone"]]);
    await waitFor(() => expect(result.current.status.kind).toBe("saved"));
  });

  it("an edit made while the clash is being merged is not lost", async () => {
    const theirs = { issues: [{ ...base().issues[0], title: "Their title" }, base().issues[1]] };
    const save = vi.fn<SaveFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) }).mockResolvedValue(ok(5));
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, debounceMs: 0, pollMs: 0 }));
    act(() => result.current.edit((d) => ({ ...d, issues: issues(d).map((i) => (i.id === "i1" ? { ...i, title: "My title" } : i)) })));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    act(() => result.current.edit((d) => ({ ...d, issues: [...issues(d), { id: "i3", title: "Late topic", notes: "", resolved: false }] })));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(issues(save.mock.calls[2][2] as MeetingDoc).map((i) => i.title)).toEqual(["My title", "Second issue", "Late topic"]);
  });
});

// The 23 Nov 2026 audit of every meeting tab: nothing here fails silently.
describe("useMeetingSync, no silent failures", () => {
  it("says so when live updates stop arriving, and when they are back", async () => {
    const load = vi.fn<LoadFn>().mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save: vi.fn<SaveFn>(), load, debounceMs: 0, pollMs: 10 }));
    expect(result.current.offline).toBe(false);
    await waitFor(() => expect(result.current.offline).toBe(true));
    load.mockResolvedValue({ ok: true, loaded: loaded(3, base()) });
    await waitFor(() => expect(result.current.offline).toBe(false));
  });

  it("tells the person when their change replaced someone else's (and still saves on top of theirs)", async () => {
    const theirs = { issues: [{ ...base().issues[0], title: "Their title" }, base().issues[1]] };
    const save = vi.fn<SaveFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest: loaded(4, theirs) }).mockResolvedValue(ok(5));
    const { result } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, debounceMs: 0, pollMs: 0 }));
    act(() => result.current.edit((d) => ({ ...d, issues: issues(d).map((i) => (i.id === "i1" ? { ...i, title: "My title" } : i)) })));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(result.current.mergeNote?.[0]).toMatch(/First issue|i1|issues/);
    act(() => result.current.dismissMergeNote());
    expect(result.current.mergeNote).toBeNull();
  });

  it("sends an edit still waiting for its save when the page is left", async () => {
    const save = vi.fn<SaveFn>().mockResolvedValue(ok(4));
    const { result, unmount } = renderHook(() => useMeetingSync({ meetingKey: "leadership", initial: loaded(3, base()), save, debounceMs: 60_000, pollMs: 0 }));
    act(() => result.current.edit((d) => ({ ...d, issues: [...issues(d), { id: "i3", title: "Late", notes: "", resolved: false }] })));
    expect(save).not.toHaveBeenCalled();
    unmount();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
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
