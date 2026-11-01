"use server";

import { isMeetingKey } from "@/lib/meetings/config";
import { listMyMeetings, saveMeeting, type SaveOutcome } from "@/lib/meetings/data.server";

/**
 * Saves one meeting as the signed-in person. Server Functions can be called directly,
 * so the key and shape are checked here and the database re-checks the person's role.
 */
export async function saveMeetingAction(key: string, expectedVersion: number, doc: Record<string, unknown>): Promise<SaveOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key)) return { ok: false, kind: "invalid", message: "Unknown meeting." };
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, kind: "invalid", message: "Invalid version." };
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, kind: "invalid", message: "Invalid meeting data." };
  const mine = await listMyMeetings();
  if (!mine.ok) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  if (!mine.meetings.some((m) => m.key === key)) return { ok: false, kind: "forbidden", message: "You do not have access to this meeting." };
  return saveMeeting(key, expectedVersion, doc);
}
