import { describe, expect, it } from "vitest";

import {
  assignmentTrackerText,
  boxOf,
  currentSummary,
  gridGroups,
  lateDay,
  sentDays,
  periodLabel,
  personTotals,
  statusOf,
  submissionCount,
  submissionPeriods,
  trackerBoxes,
  weekOf,
  type AssignmentMark,
  type AssignmentPeriod,
  type AssignmentPerson,
  type AssignmentSubmission,
  type AssignmentTracker,
} from "./assignments";

/* AI Training reviewer, 29 Dec 2026, on the AI Training monthly grid. Each describe is her wording; the people are invented. */
const TODAY = "2026-12-29";
const WREN: AssignmentPerson = { id: "w", name: "Wren", group: null, startDate: null, sortOrder: null };
const TILDA: AssignmentPerson = { id: "t", name: "Tilda Marsh", group: null, startDate: "2026-12-07", sortOrder: null, cadence: "week" };
const half = (month: string, h: 0 | 1): AssignmentPeriod => ({ month, half: h });
const week = (monday: string): AssignmentPeriod => ({ week: monday });
const done = (period: AssignmentPeriod, personId = "w"): AssignmentMark => ({ personId, period, state: "done" });
const DEC1 = half("2026-12", 0);
const DEC2 = half("2026-12", 1);
const CAUGHT_UP = [half("2026-10", 0), half("2026-10", 1), half("2026-11", 0), half("2026-11", 1)].map((p) => done(p));
const sent = (day: string, status: AssignmentSubmission["status"] = "approved", extra: Partial<AssignmentSubmission> = {}): AssignmentSubmission => ({ name: "Wren", day, status, app: "Ask Sunny", ...extra });
const read = (submissions: AssignmentSubmission[], marks: AssignmentMark[] = CAUGHT_UP, person = WREN, today = TODAY) => {
  const tracker: AssignmentTracker = { people: [person], marks, submissions };
  const boxes = trackerBoxes(tracker);
  return { tracker, boxes, at: (p: AssignmentPeriod) => statusOf(person, p, boxes, today), totals: personTotals(person, boxes, today), box: (p: AssignmentPeriod) => boxOf(boxes, person, p) };
};

describe("Show the current month first, with past months following in reverse order. Upcoming empty months shouldn't come before them.", () => {
  it("December, November, October, and no month to come", () => {
    expect(gridGroups(TODAY, "half").map((g) => g.label)).toEqual(["Dec 2026", "Nov 2026", "Oct 2026"]);
    expect(gridGroups("2027-01-01", "half").map((g) => [g.label, g.current])[0]).toEqual(["Jan 2027", true]);
  });
});

// Her sentence named two people; "Wren" stands in for them.
describe("Fix ... for Dec 16–31. It shows Done, but they still owe it. The work they submitted Dec 16 was for Dec 1–15.", () => {
  it("the first half reads Done, late with the day it was sent, and the second is still owed", () => {
    const { at, box, totals } = read([sent("2026-12-16")]);
    expect(at(DEC1)).toBe("done_late");
    expect(lateDay(box(DEC1), "done_late")).toBe("2026-12-16");
    expect(at(DEC2)).toBe("due");
    expect(totals).toEqual({ done: 5, submitted: 0, missing: 0, late: 1, extended: 0 });
  });

  it("also when the first half was marked Done by hand: the late work says more than the mark", () => {
    const { at } = read([sent("2026-12-16", "approved", { period: DEC1 })], [...CAUGHT_UP, done(DEC1)]);
    expect(at(DEC1)).toBe("done_late");
    expect(at(DEC2)).toBe("due");
  });
});

describe("A box only shows as Done once I approve the submission. Late is based on the date it was submitted, not the date I approve it.", () => {
  it("Submitted until approved", () => {
    expect(read([sent("2026-12-10", "pending")]).at(DEC1)).toBe("submitted");
    expect(read([sent("2026-12-10")]).at(DEC1)).toBe("done");
  });
  it("sent on the 15th is on time, on the 16th late, whenever it is reviewed", () => {
    expect(read([sent("2026-12-15")]).at(DEC1)).toBe("done");
    expect(read([sent("2026-12-16", "pending")]).at(DEC1)).toBe("submitted_late");
  });
});

describe("If they have a missed half, their next submission fills that one first.", () => {
  it("the oldest missed half first, one submission each, then the current one", () => {
    const { at } = read([sent("2026-12-17"), sent("2026-12-20"), sent("2026-12-28", "pending")], CAUGHT_UP.slice(0, 3));
    expect([at(half("2026-11", 1)), at(DEC1), at(DEC2)]).toEqual(["done_late", "done_late", "submitted"]);
  });
  it("with nothing missed, extra work stays in the half it was sent in", () => {
    const { at, box } = read([sent("2026-12-07"), sent("2026-12-13")]);
    expect(at(DEC1)).toBe("done");
    expect(box(DEC1).submissions).toHaveLength(2);
    expect(at(DEC2)).toBe("due");
  });
  it("work sent back for changes leaves the half open, so the next piece fills it", () => {
    const { box, at } = read([sent("2026-12-10", "changes_requested"), sent("2026-12-17")]);
    expect(box(DEC1).submissions).toHaveLength(2);
    expect(at(DEC1)).toBe("done_late");
  });
  it("a late replacement for work sent back is late while it waits, with its own day", () => {
    const { box, at, totals } = read([sent("2026-12-10", "changes_requested"), sent("2026-12-17", "pending")]);
    expect(at(DEC1)).toBe("submitted_late");
    expect(lateDay(box(DEC1), "submitted_late")).toBe("2026-12-17");
    expect(totals.late).toBe(1);
  });
  it("approving the replacement leaves the work sent back where it was, and the next half still owed", () => {
    const back = sent("2026-12-16", "changes_requested", { id: "s1" });
    const waiting = read([back, sent("2026-12-17", "pending", { id: "s2" })]);
    expect([waiting.at(DEC1), waiting.at(DEC2)]).toEqual(["submitted_late", "due"]);
    // Approving saves the half the review screen offered.
    const approved = read([back, sent("2026-12-17", "approved", { id: "s2", period: DEC1 })]);
    expect([approved.at(DEC1), approved.at(DEC2)]).toEqual(["done_late", "due"]);
  });
  it("two pieces sent on one day in different apps fill the missed half in the order they were sent", () => {
    const evening = sent("2026-12-16", "pending", { app: "Ask Sunny", sentAt: "2026-12-17T01:00:00+00:00" });
    const morning = sent("2026-12-16", "approved", { app: "Leadership Hub", sentAt: "2026-12-16T15:00:00Z" });
    const { at } = read([evening, morning]);
    expect([at(DEC1), at(DEC2)]).toEqual(["done_late", "submitted"]);
  });
  it("a half marked Done by hand keeps the work sent in it", () => {
    const { at } = read([sent("2026-12-04")], [...CAUGHT_UP.slice(0, 2), done(DEC1)]);
    expect([at(half("2026-11", 0)), at(half("2026-11", 1)), at(DEC1)]).toEqual(["missing", "missing", "done"]);
  });
  it("nothing before someone's start date is missed", () => {
    expect(read([sent("2026-12-17")], [], { ...WREN, startDate: "2026-12-16" }).at(DEC2)).toBe("done");
  });
  it("the review screen starts from the period the work fills, and the reviewer's choice wins", () => {
    const { tracker } = read([sent("2026-12-16", "pending", { id: "a" }), sent("2026-12-20", "pending", { id: "b", period: half("2026-11", 1) })]);
    expect(submissionPeriods(tracker)).toEqual({ a: DEC1, b: half("2026-11", 1) });
  });
});

describe('Track extensions under "More time": date requested, new due date and who approved it.', () => {
  const extension = { requestedOn: "2026-12-14", dueOn: "2026-12-20", approvedBy: "Pat Lee" };
  const marks: AssignmentMark[] = [...CAUGHT_UP, { personId: "w", period: DEC1, state: "extended", extension }];
  it("More time through the new due date, Missing after it", () => {
    expect(read([], marks, WREN, "2026-12-20").at(DEC1)).toBe("extended");
    expect(read([], marks, WREN, "2026-12-21").at(DEC1)).toBe("missing");
  });
  it("sent by the new due date is on time, after it late, and it still counts as Extended", () => {
    expect(read([sent("2026-12-20")], marks).at(DEC1)).toBe("done");
    expect(read([sent("2026-12-21")], marks).at(DEC1)).toBe("done_late");
    expect(read([sent("2026-12-20")], marks).totals).toMatchObject({ done: 5, late: 0, extended: 1 });
  });
  it("the AI reads all three facts", () => {
    expect(assignmentTrackerText(read([], marks).tracker, "2026-12-18")).toContain("Dec 1–15, 2026: More time (more time: requested Dec 14, 2026, new due date Dec 20, 2026, approved by Pat Lee)");
  });
});

describe("Show the number of submissions in each half. Add Late and Extended totals next to Done and Missing.", () => {
  it("counts every submission in the half, across people", () => {
    const people = [WREN, { ...WREN, id: "o", name: "Oskar Penhallow" }];
    const marks = [...CAUGHT_UP, ...CAUGHT_UP.map((m) => ({ ...m, personId: "o" }))];
    const boxes = trackerBoxes({ people, marks, submissions: [sent("2026-12-07"), sent("2026-12-13"), sent("2026-12-09", "pending", { name: "Oskar Penhallow" })] });
    expect(submissionCount(people, DEC1, boxes)).toBe(3);
    expect(submissionCount(people, DEC2, boxes)).toBe(0);
  });
});

describe("Create a weekly tracker, using the same rules by week.", () => {
  const work = (day: string, status: AssignmentSubmission["status"] = "approved") => sent(day, status, { name: "Tilda Marsh" });
  it("weeks run Monday to Sunday, newest first", () => {
    expect(weekOf("2026-12-13")).toBe("2026-12-07");
    expect(weekOf("2026-12-14")).toBe("2026-12-14");
    expect(periodLabel(week("2026-12-21"))).toBe("Week of Dec 21–27, 2026");
    expect(periodLabel(week("2026-12-28"))).toBe("Week of Dec 28, 2026–Jan 3, 2027");
    expect(gridGroups(TODAY, "week")[0]).toMatchObject({ label: "Dec 2026", current: true });
    expect(gridGroups(TODAY, "week")[0].columns.map((c) => c.label)).toEqual(["28–Jan 3", "21–27", "14–20", "7–13"]);
  });
  it("one a week: on time, waiting, and still due", () => {
    const { at, totals } = read([work("2026-12-13"), work("2026-12-20"), work("2026-12-27", "pending")], [], TILDA);
    expect(["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map((w) => at(week(w)))).toEqual(["not_started", "done", "done", "submitted", "due"]);
    expect(totals).toEqual({ done: 2, submitted: 1, missing: 0, late: 0, extended: 0 });
  });
  it("a missed week is filled first, late", () => {
    const { at } = read([work("2026-12-13"), work("2026-12-22")], [], TILDA);
    expect([at(week("2026-12-14")), at(week("2026-12-21"))]).toEqual(["done_late", "missing"]);
  });
  it("weekly people are not in this half's count, and the AI reads both", () => {
    const tracker: AssignmentTracker = { people: [WREN, TILDA], marks: CAUGHT_UP, submissions: [work("2026-12-13")] };
    expect(currentSummary(tracker, TODAY, "half").counted).toBe(1);
    expect(currentSummary(tracker, TODAY, "week").due.map((p) => p.name)).toEqual(["Tilda Marsh"]);
    const text = assignmentTrackerText(tracker, TODAY);
    expect(text).toContain("This week (weekly people, Week of Dec 28, 2026–Jan 3, 2027): 0 of 1 done.");
    expect(text).toContain("- Tilda Marsh (weekly; started Dec 7, 2026): 1 done, 2 missing, 0 late, 0 extended.");
  });
});

describe("Prevent accidental changes with a confirmation and a change history.", () => {
  it("the AI can say who changed what", () => {
    const tracker: AssignmentTracker = {
      people: [WREN],
      marks: [],
      submissions: [sent("2026-12-16", "approved", { id: "s1" })],
      changes: [
        { id: "2", at: "2026-12-29T15:00:00Z", by: "Pat Lee", personId: "w", personName: "Wren", submissionId: null, period: DEC1, before: "No mark", after: "Done by hand" },
        { id: "1", at: "2026-12-28T15:00:00Z", by: null, personId: null, personName: null, submissionId: "s1", period: null, before: "period worked out from the day it was sent", after: "counts for Dec 1–15, 2026" },
      ],
    };
    const text = assignmentTrackerText(tracker, TODAY);
    expect(text).toContain("- Dec 29, 2026, Pat Lee: Wren, Dec 1–15, 2026: No mark → Done by hand.");
    expect(text).toContain("- Dec 28, 2026, set up outside the Hub: Wren: period worked out from the day it was sent → counts for Dec 1–15, 2026.");
  });
});

describe("Pau, 30 Dec 2026: add all submission date like sent dec 16 or something", () => {
  it("every day work was sent, once each, oldest first, late or not", () => {
    const { box, at, tracker } = read([sent("2026-12-11"), sent("2026-12-09"), sent("2026-12-11", "pending")]);
    expect(at(DEC1)).toBe("done");
    expect(sentDays(box(DEC1))).toEqual(["2026-12-09", "2026-12-11"]);
    expect(assignmentTrackerText(tracker, TODAY)).toContain("Dec 1–15, 2026: Done (sent Dec 9, 2026 and Dec 11, 2026; 3 submissions; 1 more to review)");
  });

  it("a box marked by hand has no day to show", () => {
    expect(sentDays(read([], [...CAUGHT_UP, done(DEC1)]).box(DEC1))).toEqual([]);
  });
});
