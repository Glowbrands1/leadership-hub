import { describe, expect, it } from "vitest";

import {
  assignmentTrackerText,
  currentSummary,
  matchPerson,
  NEW_SUBMITTER_GROUP,
  newSubmitters,
  personTotals,
  statusOf,
  trackerBoxes,
  unmatchedSubmitters,
  type AssignmentMark,
  type AssignmentPerson,
  type AssignmentSubmission,
  type AssignmentTracker,
} from "./assignments";

/*
 * Pau, 15 Dec 2026, on the Assignments grid (everyone read Due, and several read Missing, although they had sent their
 * work): "canu make sure this syncs to those who actually submitted" / "and if approved make sure it also syncs here" /
 * "in all apps" / "bubble suny  and leadership".
 *
 * The Hub's copy of the tracker (Pau: "add it") follows the same rule. Before: the grid read only the editors' clicks, so a submission (in any app) changed nothing. Now an approved
 * submission reads Done, one sent and not yet approved reads Submitted, wherever it was sent. The people are invented.
 */

const REPORT = "canu make sure this syncs to those who actually submitted";
const person = (id: string, name: string, extra: Partial<AssignmentPerson> = {}): AssignmentPerson => ({ id, name, group: null, startDate: null, sortOrder: null, ...extra });
const WREN = person("w", "Wren");
const OSKAR = person("o", "Oskar Penhallow", { group: "STC" });
const TILDA = person("t", "Tilda Marsh", { group: "Support staff" });
const JQ = person("j", "JQ");
const PEOPLE = [WREN, OSKAR, TILDA, JQ];
const sent = (name: string, day: string, status: AssignmentSubmission["status"], app = "Leadership Hub"): AssignmentSubmission => ({ name, day, status, app });
const TODAY = "2026-12-15";
/*
 * AI Training reviewer, 29 Dec 2026: "If they have a missed half, their next submission fills that one first." So these people have
 * their earlier halves done; before that rule, a submission always counted for the half it was sent in.
 */
const doneFor = (personId: string, halves: [string, 0 | 1][]): AssignmentMark[] => halves.map(([month, half]) => ({ personId, period: { month, half }, state: "done" }));
const OCT: [string, 0 | 1][] = [["2026-10", 0], ["2026-10", 1]];
const NOV: [string, 0 | 1][] = [["2026-11", 0], ["2026-11", 1]];

describe(`${REPORT}: the grid follows the submissions in every app`, () => {
  const tracker: AssignmentTracker = {
    people: PEOPLE,
    marks: [...doneFor("w", OCT), ...doneFor("o", [...OCT, NOV[0]]), ...doneFor("t", [...OCT, ...NOV]), ...doneFor("j", [...OCT, ...NOV])],
    submissions: [
      sent("Wren Halloway", "2026-11-04", "approved", "Ask Bubbles"),
      sent("Oskar Penhallow", "2026-11-20", "approved", "Leadership Hub"),
      sent("Oskar Penhallow", "2026-12-03", "pending", "Leadership Hub"),
      sent("Tilda R. Marsh", "2026-12-09", "approved", "Leadership Hub"),
      sent("J.Q. Abernathy", "2026-12-10", "changes_requested", "Leadership Hub"),
      sent("Someone Else", "2026-12-11", "pending", "Ask Bubbles"),
    ],
  };
  const marks = trackerBoxes(tracker);

  it("approved work reads Done, whichever app it was sent in", () => {
    expect(statusOf(WREN, { month: "2026-11", half: 0 }, marks, TODAY)).toBe("done");
    expect(statusOf(OSKAR, { month: "2026-11", half: 1 }, marks, TODAY)).toBe("done");
    expect(statusOf(TILDA, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("done");
  });

  it("work sent and not approved yet reads Submitted, not Due or Missing", () => {
    expect(statusOf(OSKAR, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("submitted");
    expect(statusOf(JQ, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("submitted");
  });

  it("a half with no submission still reads Missing or Due", () => {
    expect(statusOf(WREN, { month: "2026-11", half: 1 }, marks, TODAY)).toBe("missing");
    expect(statusOf(WREN, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("due");
  });

  it("this half's summary: done, submitted and still due", () => {
    const now = currentSummary(tracker, TODAY, "half");
    expect(now.done.map((p) => p.name)).toEqual(["Tilda Marsh"]);
    expect(now.submitted.map((p) => p.name).sort()).toEqual(["JQ", "Oskar Penhallow"]);
    expect(now.due.map((p) => p.name)).toEqual(["Wren"]);
  });

  it("totals count approved work as done", () => {
    expect(personTotals(OSKAR, marks, TODAY)).toMatchObject({ done: 4, submitted: 1 });
  });

  it("someone not on the roster is listed so an editor can add them", () => {
    expect(unmatchedSubmitters(tracker)).toEqual([{ name: "Someone Else", app: "Ask Bubbles" }]);
  });

  it("the AI reads the same", () => {
    const text = assignmentTrackerText(tracker, TODAY);
    expect(text).toContain("This half: 1 of 4 done.");
    expect(text).toContain("Submitted this half, waiting for approval: JQ, Oskar Penhallow.");
    expect(text).toContain("Still due this half: Wren.");
  });
});

describe("an editor's mark and a submission together", () => {
  it("approval reads Done over More time; a pending submission never undoes an editor's Done", () => {
    const tracker: AssignmentTracker = {
      people: [{ ...WREN, startDate: "2026-11-01" }],
      marks: [
        { personId: "w", period: { month: "2026-11", half: 0 }, state: "extended" },
        { personId: "w", period: { month: "2026-11", half: 1 }, state: "done" },
      ],
      submissions: [sent("Wren", "2026-11-10", "approved"), sent("Wren", "2026-11-25", "pending")],
    };
    const marks = trackerBoxes(tracker);
    expect(statusOf(WREN, { month: "2026-11", half: 0 }, marks, TODAY)).toBe("done");
    expect(statusOf(WREN, { month: "2026-11", half: 1 }, marks, TODAY)).toBe("done");
  });

  it("late work for a half given More time fills that half, not the next one", () => {
    const tracker: AssignmentTracker = {
      people: [{ ...WREN, startDate: "2026-11-16" }],
      marks: [{ personId: "w", period: { month: "2026-11", half: 1 }, state: "extended" }],
      submissions: [sent("Wren", "2026-12-02", "approved"), sent("Wren", "2026-12-12", "pending")],
    };
    const marks = trackerBoxes(tracker);
    expect(statusOf(WREN, { month: "2026-11", half: 1 }, marks, TODAY)).toBe("done");
    expect(statusOf(WREN, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("submitted");
  });

  it("work sent before the tracker began counts for nothing", () => {
    const marks = trackerBoxes({ people: [WREN], marks: [], submissions: [sent("Wren", "2026-09-20", "approved")] });
    expect(marks.size).toBe(0);
  });
});

describe("matching a submitter to the roster", () => {
  it("full name, first and last around a middle name, or a one-name entry that is their first name", () => {
    expect(matchPerson(PEOPLE, "oskar penhallow")?.id).toBe("o");
    expect(matchPerson(PEOPLE, "Tilda R. Marsh")?.id).toBe("t");
    expect(matchPerson(PEOPLE, "Wren Halloway")?.id).toBe("w");
    expect(matchPerson(PEOPLE, "J.Q. Abernathy")?.id).toBe("j");
  });

  it("never guesses between two people", () => {
    const two = [person("a", "Wren"), person("b", "Wren Okafor")];
    expect(matchPerson(two, "Wren Halloway")).toBeNull();
    expect(matchPerson([person("a", "Wren"), person("b", "Wren")], "Wren")).toBeNull();
    expect(matchPerson(PEOPLE, "Oskar Smith")).toBeNull();
    expect(matchPerson(PEOPLE, "")).toBeNull();
  });
});

/* Pau, 15 Dec 2026: "make sure you add those people synchronise in all 3 apps ... the ones who submitted" / "if new person submits, add them there". */
describe("if new person submits, add them there", () => {
  it("everyone who submitted and is not on the roster, once each, from the half of their first submission", () => {
    const tracker: AssignmentTracker = {
      people: PEOPLE,
      marks: [],
      submissions: [
        sent("Juno Castellan", "2026-12-09", "approved", "Leadership Hub"),
        sent("Juno Castellan", "2026-12-11", "approved", "Leadership Hub"),
        sent("Pell Ostrander", "2026-11-30", "pending", "Leadership Hub"),
        sent("Pell R. Ostrander", "2026-12-13", "pending", "Ask Bubbles"),
        sent("Oskar Penhallow", "2026-12-03", "pending"),
        sent("Early Bird", "2026-09-20", "approved"),
      ],
    };
    expect(newSubmitters(tracker)).toEqual([
      { name: "Pell Ostrander", startDate: "2026-11-16" },
      { name: "Juno Castellan", startDate: "2026-12-01" },
    ]);
  });

  it("once added, nothing before their start reads Missing and their work fills in", () => {
    const juno = person("n", "Juno Castellan", { group: NEW_SUBMITTER_GROUP, startDate: "2026-12-01" });
    const tracker: AssignmentTracker = { people: [juno], marks: [], submissions: [sent("Juno Castellan", "2026-12-09", "approved")] };
    const marks = trackerBoxes(tracker);
    expect(statusOf(juno, { month: "2026-11", half: 1 }, marks, TODAY)).toBe("not_started");
    expect(statusOf(juno, { month: "2026-12", half: 0 }, marks, TODAY)).toBe("done");
    expect(newSubmitters(tracker)).toEqual([]);
  });
});
