import "server-only";

import { centralDate } from "@/lib/meetings/when";
import { TRACKER_START_MONTH, type AssignmentSubmission, type AssignmentTracker } from "./assignments";
import { loadAssignments, type Load } from "./data.server";
import { loadRemoteSubmitters } from "./remote.server";

/**
 * AI TRAINING -> ASSIGNMENTS, SERVER SIDE (Pau, 15 Dec 2026: "add it"): the Hub's roster and marks, and who sent AI
 * Training work here, in Ask Sunny and in Ask Bubbles, as one tracker. The database decides who may read it (AI
 * Training editors); the other apps are read live through their review bridges, and one that cannot be read is named
 * in `unreachable`, never a failed page. Both the page and the assistant's reader call this.
 */

/** The day before the tracker's first month, so no time zone can push a first-day submission out. */
export const SUBMITTERS_SINCE = (() => {
  const [y, m] = TRACKER_START_MONTH.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
})();

const HUB = "Leadership Hub";

const toSubmission = (row: { userName: string; status: string; createdAt: string }, app: string): AssignmentSubmission => ({
  name: row.userName,
  day: centralDate(row.createdAt),
  status: row.status === "approved" || row.status === "changes_requested" ? row.status : "pending",
  app,
});

export async function loadAssignmentTracker(): Promise<Load<AssignmentTracker>> {
  const own = await loadAssignments(SUBMITTERS_SINCE);
  if (!own.ok) return own;
  const remote = await loadRemoteSubmitters(SUBMITTERS_SINCE);
  return {
    ok: true,
    value: {
      people: own.value.people,
      marks: own.value.marks,
      submissions: [...own.value.submitters.map((r) => toSubmission(r, HUB)), ...remote.rows.map((r) => toSubmission(r, r.app))].filter((s) => s.day),
      unreachable: remote.unreachable,
    },
  };
}

/** Today in the company's time zone (YYYY-MM-DD). */
export function hubToday(now: Date = new Date()): string {
  return centralDate(now.toISOString());
}
