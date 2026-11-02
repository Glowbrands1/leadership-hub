"use server";

import { viewerIsAdmin } from "@/lib/access.server";
import { isMeetingKey } from "@/lib/meetings/config";
import { getVersion, listMyMeetings, loadMeeting, saveMeeting } from "@/lib/meetings/data.server";

export type RestoreOutcome = { ok: true; version: number } | { ok: false; message: string };

/**
 * Restore an old version: its document is saved as a NEW version through the normal version-checked save, so nothing is
 * lost and the restore itself shows up in the history. Hub admins only. The live meeting clock (who is leading, whether it
 * is running) is not content, so the current clock is kept rather than resurrecting an old one.
 */
export async function restoreVersionAction(key: string, version: number): Promise<RestoreOutcome> {
  if (typeof key !== "string" || !isMeetingKey(key) || !Number.isInteger(version) || version < 1) return { ok: false, message: "That version does not exist." };
  if (!(await viewerIsAdmin())) return { ok: false, message: "Only a Leadership Hub admin can restore a version." };
  const mine = await listMyMeetings();
  if (!mine.ok || !mine.meetings.some((m) => m.key === key)) return { ok: false, message: "You do not have access to this meeting." };
  const [old, current] = await Promise.all([getVersion(key, version), loadMeeting(key)]);
  if (!old.ok || !current.ok) return { ok: false, message: "The restore did not go through. Nothing was changed." };
  if (!old.doc) return { ok: false, message: "That version does not exist." };
  if (current.loaded.version === version) return { ok: false, message: "That is already the current version." };
  const doc: Record<string, unknown> = { ...old.doc };
  if (current.loaded.doc.timer !== undefined) doc.timer = current.loaded.doc.timer;
  else delete doc.timer;
  const saved = await saveMeeting(key, current.loaded.version, doc);
  if (saved.ok) return { ok: true, version: saved.version };
  if (saved.kind === "stale") return { ok: false, message: "Someone saved the meeting just now. Reload the history and try again." };
  return { ok: false, message: saved.kind === "forbidden" ? saved.message : "The restore did not go through. Nothing was changed." };
}
