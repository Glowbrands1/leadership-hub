import { describe, expect, it } from "vitest";
import { currentNumber, numberedIssues, PENDING_SESSION, readDoc } from "./doc";
import { elapsedSeconds, emptyTimer, endedTimer, formatClock, pausedTimer, readTimer, resumedTimer, startMeeting } from "./timer";

const viewer = { id: "u1", label: "pat@example.com" };

describe("timer", () => {
  it("works out elapsed time from the start time, so nothing is saved every second", () => {
    const t = { ...emptyTimer(), started: true, running: true, startedAt: 1_000, accum: 5_000 };
    expect(elapsedSeconds(t, 4_000)).toBe(8);
    const p = pausedTimer(t, 4_000);
    expect(p).toMatchObject({ running: false, startedAt: null, accum: 8_000 });
    expect(elapsedSeconds(p, 999_999)).toBe(8); // paused: does not move
    expect(elapsedSeconds(resumedTimer(p, 10_000), 12_000)).toBe(10);
    expect(endedTimer(t, 4_000)).toMatchObject({ ended: true, running: false });
  });
  it("formats the clock", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(3725)).toBe("62:05");
  });
  it("reads a missing or odd timer as a stopped clock", () => {
    expect(readTimer({})).toEqual(emptyTimer());
    expect(readTimer({ timer: "nope" })).toEqual(emptyTimer());
    expect(readTimer({ timer: { started: true, running: true } }).started).toBe(true);
  });
});

describe("startMeeting: the Leadership L10's numbers given before Start (QA, 15 Nov 2026)", () => {
  it("carries numbers given before Start (session \"pending\") over to the new session; an older session's numbers stay old", () => {
    const now = 1_700_000_000_000;
    const doc = readDoc({
      issues: [
        { id: "a", title: "Numbered before Start", notes: "", resolved: false, rank: 1, rankSession: PENDING_SESSION },
        { id: "b", title: "Numbered last week", notes: "", resolved: false, rank: 2, rankSession: "2026-11-09T15:00:00.000Z" },
        { id: "c", title: "Not numbered", notes: "", resolved: false },
      ],
    });
    const d = startMeeting(doc, now, { id: "u1", label: "u1" }, []);
    const session = readTimer(d).sessionId!;
    expect(session).toBe(new Date(now).toISOString());
    expect(numberedIssues(d.issues, session).map((i) => [i.id, currentNumber(i, session)])).toEqual([["a", 1]]);
    expect(d.issues.find((i) => i.id === "b")).toMatchObject({ rank: 2, rankSession: "2026-11-09T15:00:00.000Z" });
    expect(d.issues.find((i) => i.id === "c")).not.toHaveProperty("rankSession");
  });
});

describe("startMeeting", () => {
  const attendees = [{ id: "a", name: "Pat", role: "", shared: true, rating: 9 }];
  it("starts the clock, makes the starter the leader, and clears ratings and Business Best", () => {
    const d = startMeeting(readDoc({}), 1_700_000_000_000, viewer, attendees);
    const t = readTimer(d);
    expect(t).toMatchObject({ started: true, running: true, startedAt: 1_700_000_000_000, leader: "u1", leaderLabel: "pat@example.com", leaderView: "business-best", ended: false });
    expect(t.sessionId).toBe(new Date(1_700_000_000_000).toISOString());
    expect(d.attendees[0]).toMatchObject({ shared: false, rating: null });
  });
  it("rolls to-dos over: done drop off, open carry, and one that has survived two meetings becomes an issue", () => {
    const d = startMeeting(
      readDoc({
        todos: [
          { id: "t1", text: "done", owner: "Pat", done: true },
          { id: "t2", text: "new", owner: "Pat", done: false },
          { id: "t3", text: "old", owner: "Sam", done: false, carryCount: 1 },
        ],
        issues: [{ id: "i1", title: "x", notes: "", resolved: true, resolvedSession: "pending" }],
      }),
      1,
      viewer,
      [],
    );
    expect(d.todos.map((t) => [t.id, t.carryCount, t.escalated ?? false])).toEqual([["t2", 1, false], ["t3", 2, true]]);
    expect(d.issues.map((i) => i.title)).toEqual(["x", "Overdue to-do: old"]);
    expect(d.issues[0].resolvedSession).toBe("prior");
    expect(d.issues[1]).toMatchObject({ addedBy: "Sam", resolved: false });
    // starting again does not escalate the same to-do twice
    const again = startMeeting(d, 2, viewer, []);
    expect(again.issues.filter((i) => i.title === "Overdue to-do: old")).toHaveLength(1);
    expect(again.issues.filter((i) => i.title === "Overdue to-do: new")).toHaveLength(1); // it has now survived two meetings too
  });
  it("keeps everything else in the document", () => {
    const d = startMeeting(readDoc({ weirdKey: { a: 1 }, rocks: [{ id: "r" }] }), 1, viewer, []);
    expect(d.weirdKey).toEqual({ a: 1 });
    expect(d.rocks).toHaveLength(1);
  });
});

describe("starting a meeting keeps the rows of people no longer shown (STC DM L10, 13 Nov 2026)", () => {
  it("resets the people shown and leaves the hidden rows exactly as they were", () => {
    const hidden = { id: "att-dj", name: "DJ Wade", role: "", shared: true, rating: 9 };
    const shown = [{ id: "att-sarah", name: "Sarah Cotton", role: "", shared: true, rating: 8 }];
    const d = startMeeting(readDoc({ attendees: [...shown, hidden] }), 1, { id: "v", label: "v@example.test" }, shown);
    expect(d.attendees).toEqual([{ ...shown[0], shared: false, rating: null }, hidden]);
  });
});
