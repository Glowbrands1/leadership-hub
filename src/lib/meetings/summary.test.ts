import { describe, expect, it } from "vitest";
import { anyLocationTagged, locationCount, summarizeMeeting } from "./summary";

// Synthetic data only.
const doc = {
  issues: [
    { id: "1", title: "open", notes: "", resolved: false },
    { id: "2", title: "open at a location", notes: "", resolved: false, locationId: "kc-plaza" },
    { id: "3", title: "solved", notes: "", resolved: true, locationId: "kc-plaza" },
  ],
  todos: [
    { id: "a", text: "open", owner: "x", done: false, locationId: "kc-plaza" },
    { id: "b", text: "done", owner: "x", done: true },
  ],
  rocks: [
    { id: "r1", title: "off", owner: "Company", status: "off-track", milestones: [] },
    { id: "r2", title: "off but archived", owner: "Company", status: "off-track", archived: true, milestones: [] },
    { id: "r3", title: "fine", owner: "Company", status: "on-track", milestones: [] },
  ],
};

describe("summarizeMeeting", () => {
  it("counts only what is open, and only active off-track rocks", () => {
    const s = summarizeMeeting("leadership", "Leadership L10", doc);
    expect(s).toMatchObject({ key: "leadership", openIssues: 2, openTodos: 1, offTrackRocks: 1 });
  });
  it("counts open items per location only where an item carries a location", () => {
    const s = summarizeMeeting("leadership", "L", doc);
    expect(s.byLocation).toEqual({ "kc-plaza": 2 });
    expect(locationCount([s, summarizeMeeting("x", "X", doc)], "kc-plaza")).toBe(4);
    expect(locationCount([s], "somewhere-else")).toBe(0);
  });
  it("says no location is tagged when no item carries one (the imported Lovable data has none)", () => {
    const real = summarizeMeeting("leadership", "L", { issues: [{ id: "1", title: "t", notes: "", resolved: false }], todos: [], rocks: [] });
    expect(anyLocationTagged([real])).toBe(false);
    expect(anyLocationTagged([summarizeMeeting("l", "L", doc)])).toBe(true);
  });
  it("handles an empty meeting", () => {
    expect(summarizeMeeting("bcs-dm", "BCS", {})).toMatchObject({ openIssues: 0, openTodos: 0, offTrackRocks: 0, byLocation: {} });
  });
});
