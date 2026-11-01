import { readDoc } from "./doc";

/** What the Home page needs from one meeting: how much is open right now. */
export interface MeetingSummary {
  key: string;
  name: string;
  openIssues: number;
  openTodos: number;
  offTrackRocks: number;
  /** Open issues and to-dos that carry a hub location id (none of the imported Lovable data does yet). */
  byLocation: Record<string, number>;
}

export function summarizeMeeting(key: string, name: string, rawDoc: Record<string, unknown>): MeetingSummary {
  const doc = readDoc(rawDoc);
  const byLocation: Record<string, number> = {};
  const tag = (item: Record<string, unknown>) => {
    if (typeof item.locationId === "string" && item.locationId) byLocation[item.locationId] = (byLocation[item.locationId] ?? 0) + 1;
  };
  const issues = doc.issues.filter((i) => !i.resolved);
  const todos = doc.todos.filter((t) => !t.done);
  issues.forEach(tag);
  todos.forEach(tag);
  return {
    key,
    name,
    openIssues: issues.length,
    openTodos: todos.length,
    offTrackRocks: doc.rocks.filter((r) => !r.archived && r.status === "off-track").length,
    byLocation,
  };
}

/** True when at least one open item in any meeting is tied to a location, so a per-location count means something. */
export function anyLocationTagged(summaries: MeetingSummary[]): boolean {
  return summaries.some((s) => Object.keys(s.byLocation).length > 0);
}

export function locationCount(summaries: MeetingSummary[], locationId: string): number {
  return summaries.reduce((sum, s) => sum + (s.byLocation[locationId] ?? 0), 0);
}
