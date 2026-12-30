import { describe, expect, it } from "vitest";

import {
  assignmentTrackerText,
  boxOf,
  personTotals,
  statusOf,
  submissionPeriods,
  trackerBoxes,
  toReview,
  type AssignmentMark,
  type AssignmentPerson,
  type AssignmentSubmission,
  type AssignmentTracker,
} from "./assignments";

/*
 * Pau, 28 Dec 2026, on the Assignments grid: "can you check the problem in the AI assignment pls its not syncing i
 * think" / "should be done (late)". Work sent on 16 Dec for the 1st to 15th left that half Missing and filled the next
 * one; and a Done box hid a second submission still waiting for review. The people are invented.
 */
const REPORT = "its not syncing i think / should be done (late)";
const WREN: AssignmentPerson = { id: "w", name: "Wren", group: null, startDate: null, sortOrder: null };
const TODAY = "2026-12-28";
const done = (month: string, half: 0 | 1): AssignmentMark => ({ personId: "w", period: { month, half }, state: "done" });
const UP_TO_DATE = [done("2026-10", 0), done("2026-10", 1), done("2026-11", 0), done("2026-11", 1)];
const sent = (day: string, status: AssignmentSubmission["status"], extra: Partial<AssignmentSubmission> = {}): AssignmentSubmission => ({ name: "Wren", day, status, app: "Leadership Hub", ...extra });
const read = (submissions: AssignmentSubmission[], marks = UP_TO_DATE, person = WREN) => {
  const tracker: AssignmentTracker = { people: [person], marks, submissions };
  const boxes = trackerBoxes(tracker);
  return { tracker, boxes, at: (month: string, half: 0 | 1) => statusOf(person, { month: month, half: half }, boxes, TODAY) };
};
const FIRST_HALF = { month: "2026-12", half: 0 } as const;

describe(REPORT, () => {
  it("sent on the 16th, not reviewed yet: the half it is late for reads Submitted, late, not Missing", () => {
    const { at, boxes } = read([sent("2026-12-16", "pending")]);
    expect(at("2026-12", 0)).toBe("submitted_late");
    expect(at("2026-12", 1)).toBe("due");
    expect(personTotals(WREN, boxes, TODAY)).toMatchObject({ missing: 0, submitted: 1, late: 1 });
  });

  it("approved for the 1st to 15th: Done, late there, and the next half is still Due", () => {
    const { at, boxes } = read([sent("2026-12-16", "approved", { period: FIRST_HALF })]);
    expect(at("2026-12", 0)).toBe("done_late");
    expect(at("2026-12", 1)).toBe("due");
    expect(personTotals(WREN, boxes, TODAY)).toMatchObject({ done: 5, missing: 0, late: 1 });
  });

  it("the reviewer's choice wins over the day it was sent, even weeks later", () => {
    const { at } = read([sent("2026-12-22", "approved", { period: { month: "2026-11", half: 1 } })], UP_TO_DATE.slice(0, 3));
    expect(at("2026-11", 1)).toBe("done_late");
    expect(at("2026-12", 1)).toBe("due");
  });

  // Changed on purpose, AI Training reviewer, 29 Dec 2026: "If they have a missed half, their next submission fills that one first."
  // Approved work used to stay in the half it was sent in, and only work sent in the first 3 days filled a missed one.
  it("with no period chosen, work fills the missed half first, approved or not, however long after", () => {
    for (const day of ["2026-12-16", "2026-12-27"]) {
      expect(read([sent(day, "approved")]).at("2026-12", 0)).toBe("done_late");
      expect(read([sent(day, "pending")]).at("2026-12", 0)).toBe("submitted_late");
      expect(read([sent(day, "approved")]).at("2026-12", 1)).toBe("due");
    }
  });

  it("nobody is late for a half before they started, or one an editor marked Done", () => {
    expect(read([sent("2026-12-16", "pending")], [], { ...WREN, startDate: "2026-12-16" }).at("2026-12", 1)).toBe("submitted");
    expect(read([sent("2026-12-16", "pending")], [...UP_TO_DATE, done("2026-12", 0)]).at("2026-12", 1)).toBe("submitted");
  });

  it("work sent after a half given More time is not late", () => {
    const extended = { personId: "w", period: { month: "2026-12", half: 0 }, state: "extended" } as const;
    expect(read([sent("2026-12-20", "approved")], [...UP_TO_DATE, extended]).at("2026-12", 0)).toBe("done");
  });

  it("on-time work and late work for one half read Done, whichever came first", () => {
    const both = [sent("2026-12-10", "approved"), sent("2026-12-16", "approved", { period: FIRST_HALF })];
    expect(read(both).at("2026-12", 0)).toBe("done");
  });
});

describe("a Done box with another submission waiting for review", () => {
  const { tracker, boxes, at } = read([sent("2026-12-17", "approved", { id: "a" }), sent("2026-12-27", "pending", { id: "b" })], [...UP_TO_DATE, done("2026-12", 0)]);

  it("still reads Done and counts the one waiting", () => {
    expect(at("2026-12", 1)).toBe("done");
    expect(toReview(boxOf(boxes, WREN, { month: "2026-12", half: 1 }))).toBe(1);
  });

  it("the review screen starts from the period each one counts for now", () => {
    expect(submissionPeriods(tracker)).toEqual({ a: { month: "2026-12", half: 1 }, b: { month: "2026-12", half: 1 } });
  });

  it("the AI reads it, and late work, in the grid's words", () => {
    // Changed on purpose, 30 Dec 2026: every day work was sent is listed, not only a late one.
    expect(assignmentTrackerText(tracker, TODAY)).toMatch(/Dec 16–31, 2026: Done \(sent Dec \d+, 2026 and Dec \d+, 2026; 2 submissions; 1 more to review\)/);
    const late = assignmentTrackerText(read([sent("2026-12-16", "approved", { period: FIRST_HALF })]).tracker, TODAY);
    expect(late).toContain("Dec 1–15, 2026: Done, late (sent Dec 16, 2026)");
    expect(late).toContain("5 done, 0 missing, 1 late, 0 extended.");
  });
});
