import { describe, expect, it } from "vitest";
import { mergeThreeWay } from "./merge";

const doc = (issues: object[], extra: object = {}) => ({ issues, ...extra });

describe("mergeThreeWay", () => {
  it("keeps my edit and their edit when they touched different issues", () => {
    const base = doc([{ id: "a", title: "A" }, { id: "b", title: "B" }]);
    const mine = doc([{ id: "a", title: "A edited by me" }, { id: "b", title: "B" }]);
    const theirs = doc([{ id: "a", title: "A" }, { id: "b", title: "B edited by them" }]);
    const r = mergeThreeWay(base, mine, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.merged).toEqual(doc([{ id: "a", title: "A edited by me" }, { id: "b", title: "B edited by them" }]));
  });
  it("keeps issues added by both people", () => {
    const base = doc([{ id: "a", title: "A" }]);
    const r = mergeThreeWay(base, doc([{ id: "a", title: "A" }, { id: "m", title: "mine" }]), doc([{ id: "a", title: "A" }, { id: "t", title: "theirs" }]));
    expect(r.conflicts).toEqual([]);
    expect((r.merged as { issues: { id: string }[] }).issues.map((i) => i.id).sort()).toEqual(["a", "m", "t"]);
  });
  it("merges scorecard cells by position", () => {
    const row = (weeks: (number | null)[]) => doc([], { scorecard: [{ id: "r", weeks }] });
    const r = mergeThreeWay(row([1, 2, null]), row([1, 2, 9]), row([1, 5, null]));
    expect(r.conflicts).toEqual([]);
    expect(r.merged).toEqual(row([1, 5, 9]));
  });
  it("reports a conflict when both changed the same field, and uses theirs until chosen", () => {
    const base = doc([{ id: "a", title: "A" }]);
    const r = mergeThreeWay(base, doc([{ id: "a", title: "mine" }]), doc([{ id: "a", title: "theirs" }]));
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]).toContain("title");
    expect(r.merged).toEqual(doc([{ id: "a", title: "theirs" }]));
  });
  it("drops an item I removed if nobody changed it, but flags it if they did", () => {
    const base = doc([{ id: "a", title: "A" }, { id: "b", title: "B" }]);
    const gone = mergeThreeWay(base, doc([{ id: "b", title: "B" }]), doc([{ id: "a", title: "A" }, { id: "b", title: "B" }]));
    expect(gone.conflicts).toEqual([]);
    expect(gone.merged).toEqual(doc([{ id: "b", title: "B" }]));
    const clash = mergeThreeWay(base, doc([{ id: "b", title: "B" }]), doc([{ id: "a", title: "A changed" }, { id: "b", title: "B" }]));
    expect(clash.conflicts).toHaveLength(1);
  });
  it("takes theirs wholesale when I changed nothing", () => {
    const base = doc([{ id: "a", title: "A" }]);
    const theirs = doc([{ id: "a", title: "A2" }]);
    expect(mergeThreeWay(base, base, theirs).merged).toEqual(theirs);
  });
});

describe("mergeThreeWay choosing a side for clashes", () => {
  const base = { issues: [{ id: "a", title: "A" }], other: { id: "x" } };
  const mine = { issues: [{ id: "a", title: "mine" }], other: { id: "x" } };
  const theirs = { issues: [{ id: "a", title: "theirs" }], other: { id: "x" } };
  it("keeps the clashing value from the chosen side and still has no other differences", () => {
    expect(mergeThreeWay(base, mine, theirs, "", "local").merged).toEqual(mine);
    expect(mergeThreeWay(base, mine, theirs, "", "remote").merged).toEqual(theirs);
    expect(mergeThreeWay(base, mine, theirs, "", "local").conflicts).toEqual(mergeThreeWay(base, mine, theirs, "", "remote").conflicts);
  });
});

// Madeline Patterson (Ask Sunny DM L10), 23 Nov 2026: "issues › GB for DM and Office use › resolvedAt" stopped her page all meeting.
describe("two people solving the same issue is not a clash", () => {
  const issue = (over: Record<string, unknown>) => ({ id: "i1", title: "GB for DM and Office use", notes: "", resolved: false, ...over });
  it("has no conflict and keeps the earlier solve time", () => {
    const base = { issues: [issue({})] };
    const mine = { issues: [issue({ resolved: true, resolvedSession: "s1", resolvedAt: "2026-11-23T08:10:05.000Z" })] };
    const theirs = { issues: [issue({ resolved: true, resolvedSession: "s1", resolvedAt: "2026-11-23T08:10:09.000Z" })] };
    for (const prefer of ["remote", "local"] as const) {
      const r = mergeThreeWay(base, mine, theirs, "", prefer);
      expect(r.conflicts).toEqual([]);
      expect((r.merged as typeof base).issues[0]).toMatchObject({ resolved: true, resolvedAt: "2026-11-23T08:10:05.000Z" });
    }
  });
});
