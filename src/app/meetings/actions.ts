"use server";

import { isMeetingKey } from "@/lib/meetings/config";
import { deleteRecap, endMeeting, getViewer, listMyMeetings, loadMeeting, saveMeeting, viewerIsHubAdmin, type DeleteOutcome, type EndOutcome, type SaveOutcome, loadAdditions, loadRemovals, setAttendeeRemoved, setMeetingArchived, type ChangeOutcome } from "@/lib/meetings/data.server";
import type { Additions, Removals } from "@/lib/meetings/removals";
import { sendIssue, type SendOutcome } from "@/lib/meetings/send-issue";

/** Every save and refresh also says what time the server thinks it is, so screens can correct for a wrong laptop clock. */
export type Timed<T> = T & { serverTime?: number };
import type { LoadedMeeting, MeetingInfo, RecapInput } from "@/lib/meetings/types";

/**
 * Saves one meeting as the signed-in person. Server Functions can be called directly,
 * so the key and shape are checked here and the database re-checks the person's role.
 */
export async function saveMeetingAction(key: string, expectedVersion: number, doc: Record<string, unknown>): Promise<Timed<SaveOutcome>> {
  return { ...(await saveChecked(key, expectedVersion, doc)), serverTime: Date.now() };
}

async function saveChecked(key: string, expectedVersion: number, doc: Record<string, unknown>): Promise<SaveOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key)) return { ok: false, kind: "invalid", message: "Unknown meeting." };
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, kind: "invalid", message: "Invalid version." };
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, kind: "invalid", message: "Invalid meeting data." };
  const mine = await listMyMeetings();
  if (!mine.ok) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  if (!mine.meetings.some((m) => m.key === key)) return { ok: false, kind: "forbidden", message: "You do not have access to this meeting." };
  return saveMeeting(key, expectedVersion, doc);
}

const isList = (v: unknown) => Array.isArray(v);

/** Ends a meeting: saves its recap once per session. Re-checked here because Server Functions can be called directly. */
export async function endMeetingAction(key: string, input: RecapInput): Promise<EndOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key)) return { ok: false, kind: "invalid", message: "Unknown meeting." };
  if (!input || typeof input.sessionId !== "string" || !input.sessionId || input.sessionId.length > 64) return { ok: false, kind: "invalid", message: "Invalid recap." };
  if (typeof input.cascade !== "string" || !isList(input.attendees) || !isList(input.openTodos) || !isList(input.resolvedIssues)) return { ok: false, kind: "invalid", message: "Invalid recap." };
  if (input.ratingAvg !== null && (typeof input.ratingAvg !== "number" || input.ratingAvg < 1 || input.ratingAvg > 10)) return { ok: false, kind: "invalid", message: "Invalid rating." };
  if (typeof input.durationSeconds !== "number" || input.durationSeconds < 0) return { ok: false, kind: "invalid", message: "Invalid duration." };
  const mine = await listMyMeetings();
  if (!mine.ok) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  if (!mine.meetings.some((m) => m.key === key)) return { ok: false, kind: "forbidden", message: "You do not have access to this meeting." };
  return endMeeting(key, input);
}

/** The latest saved version, for keeping a screen in step with the rest of the meeting. Read only. */
export async function loadMeetingAction(key: string): Promise<Timed<{ ok: true; loaded: LoadedMeeting } | { ok: false }>> {
  return { ...(await loadChecked(key)), serverTime: Date.now() };
}

async function loadChecked(key: string): Promise<{ ok: true; loaded: LoadedMeeting } | { ok: false }> {
  if (typeof key !== "string" || !isMeetingKey(key)) return { ok: false };
  const mine = await listMyMeetings();
  if (!mine.ok || !mine.meetings.some((m) => m.key === key)) return { ok: false };
  const res = await loadMeeting(key);
  return res.ok ? { ok: true, loaded: res.loaded } : { ok: false };
}

/** Deletes a recap (soft delete, hub admins only). Checked here and again in the database. */
export async function deleteRecapAction(id: string): Promise<DeleteOutcome> {
  if (typeof id !== "string" || !id || id.length > 64) return { ok: false, kind: "invalid", message: "Unknown recap." };
  if (!(await viewerIsHubAdmin())) return { ok: false, kind: "forbidden", message: "Only hub admins can delete recaps." };
  return deleteRecap(id);
}

/** The meetings the signed-in person can open, for the sidebar's Meetings pop-up (the database decides, as on /meetings). */
export async function myMeetingsAction(): Promise<{ ok: true; meetings: MeetingInfo[]; removals?: Removals; additions?: Additions } | { ok: false }> {
  const [mine, removals, additions] = await Promise.all([listMyMeetings(), loadRemovals(), loadAdditions()]);
  return mine.ok ? { ok: true, meetings: mine.meetings, removals: removals ?? {}, additions } : { ok: false };
}

/** Takes a person off a meeting, or puts them back. Hub admins only, like the buttons; the database checks again. */
export async function setAttendeeRemovedAction(key: string, name: string, removed: boolean): Promise<ChangeOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key) || typeof name !== "string" || !name || name.length > 80 || typeof removed !== "boolean") return { ok: false, message: "Unknown person or meeting." };
  if (!(await viewerIsHubAdmin())) return { ok: false, message: "Only a Hub admin can change who is on this meeting." };
  return setAttendeeRemoved(key, name, removed);
}

/** Archives or restores a meeting (hub admins only, checked in the database). */
export async function setMeetingArchivedAction(key: string, archived: boolean): Promise<ChangeOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key) || typeof archived !== "boolean") return { ok: false, message: "Unknown meeting." };
  return setMeetingArchived(key, archived);
}

/**
 * "Send to meeting" on IDS: copies one issue onto another meeting's IDS, "Sent from" this one (send-issue.ts). Both
 * meetings must be ones the person can open (the database lists them, and checks the role again on the save).
 */
export async function sendIssueAction(fromKey: string, issueId: string, toKey: string): Promise<SendOutcome> {
  if (typeof fromKey !== "string" || !isMeetingKey(fromKey) || typeof toKey !== "string" || !isMeetingKey(toKey)) return { ok: false, message: "Unknown meeting." };
  if (typeof issueId !== "string" || !issueId || issueId.length > 64) return { ok: false, message: "Unknown issue." };
  const mine = await listMyMeetings();
  if (!mine.ok) return { ok: false, message: "The meetings database is not connected." };
  const from = mine.meetings.find((m) => m.key === fromKey);
  const to = mine.meetings.find((m) => m.key === toKey);
  if (!from || !to) return { ok: false, message: "You do not have access to that meeting." };
  const viewer = await getViewer();
  return sendIssue(
    {
      load: loadMeeting,
      save: async (key, version, doc) => {
        const r = await saveMeeting(key, version, doc);
        return r.ok ? { ok: true } : { ok: false, stale: r.kind === "stale", message: r.kind === "stale" ? undefined : r.message };
      },
    },
    { from: { key: from.key, name: from.name }, to: { key: to.key, name: to.name }, issueId, by: viewer.name },
  );
}
