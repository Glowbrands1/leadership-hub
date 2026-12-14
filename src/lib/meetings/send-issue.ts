import { newItemId } from "./doc";
import type { Issue, LoadedMeeting } from "./types";

/**
 * "Send to meeting" on IDS (Marissa, 10 Dec 2026: "if I had something on like the DM L10, I could send it to another
 * meeting … send it over to the store-level calls … we could send it over to a DM call"; Pau: the copy says it was
 * "Sent from" that meeting).
 *
 * The issue is COPIED onto the other meeting's short-term IDS list: title, discussion notes and owner, with `sentFrom`
 * naming the meeting, the issue and who sent it. The original stays where it is and records `sentTo`. Votes, numbers,
 * the solved state and files stay behind: files live in the first meeting's folder, which the other meeting's
 * attendees may not open.
 *
 * The same code runs for the Hub's page (actions.ts) and for Ask Sunny / Ask Bubbles (the partner op "send-issue"):
 * only `load` and `save` differ, and both are the person's own, role-checked reads and saves. Kept free of server-only
 * imports so it can be tested with a fake store.
 */

export type SentFrom = NonNullable<Issue["sentFrom"]>;
export type SentTo = NonNullable<Issue["sentTo"]>[number];

/** The longest title and notes a sent issue carries (a meeting document is capped at 1 MB in the database). */
const MAX_TITLE = 2_000;
const MAX_NOTES = 20_000;

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** What a sent issue says it came from, or null for an issue added in its own meeting. */
export function sentFromOf(issue: Issue): SentFrom | null {
  const s = issue.sentFrom as Partial<SentFrom> | undefined;
  return s && typeof s === "object" && typeof s.meetingName === "string" && s.meetingName ? (s as SentFrom) : null;
}

/** The meetings this issue was sent to (newest last). */
export function sentToOf(issue: Issue): SentTo[] {
  return Array.isArray(issue.sentTo) ? (issue.sentTo as SentTo[]).filter((s) => s && typeof s.meetingName === "string" && s.meetingName) : [];
}

/** The copy that lands on the other meeting's short-term list. */
export function copyForMeeting(issue: Issue, from: SentFrom, id: string = newItemId()): Issue {
  const owner = str(issue.owner).trim();
  const addedBy = str(issue.addedBy).trim();
  return {
    id,
    title: str(issue.title).slice(0, MAX_TITLE),
    notes: str(issue.notes).slice(0, MAX_NOTES),
    resolved: false,
    ...(owner ? { owner } : {}),
    // Who raised it in the first meeting, as on the original row.
    ...(addedBy ? { addedBy } : {}),
    sentFrom: from,
  };
}

/** The open copy already sent from this issue, if any (sending again is then a no-op). */
export function alreadySent(issues: Issue[], fromKey: string, issueId: string): Issue | undefined {
  return issues.find((i) => !i.resolved && sentFromOf(i)?.meetingKey === fromKey && sentFromOf(i)?.issueId === issueId);
}

/** The original issue after a send: `sentTo` gains the meeting (one entry per meeting, the latest send). */
export function markSent(issue: Issue, to: SentTo): Issue {
  return { ...issue, sentTo: [...sentToOf(issue).filter((s) => s.meetingKey !== to.meetingKey), to] };
}

/** "Sent from BCS DM L10 by Pat · Dec 11" and the like, for the row's title and the opened issue. */
export function sentLabel(kind: "from" | "to", s: { meetingName: string; by?: string; at?: string }): string {
  const day = s.at && !Number.isNaN(Date.parse(s.at)) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }).format(new Date(s.at)) : "";
  return [`Sent ${kind} ${s.meetingName}`, s.by ? `by ${s.by}` : "", day ? `· ${day}` : ""].filter(Boolean).join(" ");
}

export type SendOutcome = { ok: true; already: boolean; sentTo: SentTo } | { ok: false; message: string };

export interface SendIo {
  load: (key: string) => Promise<{ ok: true; loaded: LoadedMeeting } | { ok: false }>;
  /** A version-checked save; "stale" when someone saved first. */
  save: (key: string, expectedVersion: number, doc: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; stale: boolean; message?: string }>;
}

const issuesOf = (doc: Record<string, unknown>): Issue[] => (Array.isArray(doc.issues) ? (doc.issues as Issue[]) : []);

/**
 * Copies issue `issueId` of meeting `from` onto meeting `to`'s IDS, as the person (`by`). The caller has checked that
 * the person may open both meetings; `io.save` checks it again. A save that loses a race is retried on the newer
 * version, so an edit someone else makes meanwhile is kept.
 */
export async function sendIssue(
  io: SendIo,
  input: { from: { key: string; name: string }; to: { key: string; name: string }; issueId: string; by: string; now?: Date },
): Promise<SendOutcome> {
  const { from, to, issueId, by } = input;
  if (from.key === to.key) return { ok: false, message: "Pick another meeting: this issue is already in this one." };
  const source = await io.load(from.key);
  if (!source.ok) return { ok: false, message: "The issue could not be sent just now. Nothing was changed: try again." };
  const issue = issuesOf(source.loaded.doc).find((i) => i.id === issueId);
  // The page saves a second or two after a change: a brand-new issue may not be saved yet.
  if (!issue) return { ok: false, message: "This issue is not saved yet. Wait for “All changes saved”, then send it again." };
  const at = (input.now ?? new Date()).toISOString();
  const sentTo: SentTo = { meetingKey: to.key, meetingName: to.name, by, at };
  const copy = copyForMeeting(issue, { meetingKey: from.key, meetingName: from.name, issueId, by, at });
  for (let attempt = 0; attempt < 4; attempt++) {
    const target = await io.load(to.key);
    if (!target.ok) return { ok: false, message: `${to.name} could not be opened just now. Nothing was changed: try again.` };
    const doc = target.loaded.doc ?? {};
    if (alreadySent(issuesOf(doc), from.key, issueId)) return { ok: true, already: true, sentTo };
    const saved = await io.save(to.key, target.loaded.version, { ...doc, issues: [...issuesOf(doc), copy] });
    if (saved.ok) return { ok: true, already: false, sentTo };
    if (!saved.stale) return { ok: false, message: saved.message ?? `The issue could not be added to ${to.name}. Nothing was changed: try again.` };
  }
  return { ok: false, message: `${to.name} is being edited right now. Nothing was changed: try again in a moment.` };
}
