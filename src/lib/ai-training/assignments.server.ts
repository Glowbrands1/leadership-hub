import "server-only";

import { centralDate } from "@/lib/meetings/when";
import { NEW_SUBMITTER_GROUP, TRACKER_START_MONTH, newSubmitters, type AssignmentSubmission, type AssignmentTracker } from "./assignments";
import { addAssignmentPeople, loadAssignments, type Load } from "./data.server";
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

const toSubmission = (row: { id?: string; userName: string; status: string; createdAt: string }, app: string): AssignmentSubmission => ({
  name: row.userName,
  day: centralDate(row.createdAt),
  sentAt: row.createdAt,
  status: row.status === "approved" || row.status === "changes_requested" ? row.status : "pending",
  app,
  ...(row.id ? { id: row.id } : {}),
});

export async function loadAssignmentTracker(): Promise<Load<AssignmentTracker>> {
  const own = await loadAssignments(SUBMITTERS_SINCE);
  if (!own.ok) return own;
  const remote = await loadRemoteSubmitters(SUBMITTERS_SINCE);
  const periods = new Map(own.value.periods.map((p) => [p.submissionId, p.period]));
  const tracker: AssignmentTracker = {
    people: own.value.people,
    marks: own.value.marks,
    submissions: [...own.value.submitters.map((r) => toSubmission(r, HUB)), ...remote.rows.map((r) => toSubmission(r, r.app))]
      .filter((s) => s.day)
      .map((s) => (s.id && periods.has(s.id) ? { ...s, period: periods.get(s.id) } : s)),
    unreachable: remote.unreachable,
    changes: own.value.changes,
  };
  // Pau, 15 Dec 2026: "if new person submits, add them there". Someone who submitted in any app and is not on the
  // roster joins it, under "New submitters", from the half of their first submission (as Ask Sunny and Ask Bubbles do).
  const newcomers = newSubmitters(tracker);
  if (!newcomers.length) return { ok: true, value: tracker };
  const byStart = new Map<string, string[]>();
  for (const n of newcomers) byStart.set(n.startDate, [...(byStart.get(n.startDate) ?? []), n.name]);
  for (const [startDate, names] of byStart) {
    const added = await addAssignmentPeople({ names, group: NEW_SUBMITTER_GROUP, startDate });
    if (!added.ok) console.error("[ai-training] assignments: could not add new submitters to the roster:", added.message);
  }
  const again = await loadAssignments(SUBMITTERS_SINCE);
  return { ok: true, value: again.ok ? { ...tracker, people: again.value.people, marks: again.value.marks, changes: again.value.changes } : tracker };
}

/** Today in the company's time zone (YYYY-MM-DD). */
export function hubToday(now: Date = new Date()): string {
  return centralDate(now.toISOString());
}
