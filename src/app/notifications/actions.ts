"use server";

import { isPrefKind } from "@/lib/notifications/logic";
import { isNoteId } from "@/lib/notifications/app-bells";
import { getPrefs, listNotifications, markAllRead, markRead, sendNote, setPref, unreadCount } from "@/lib/notifications/data.server";
import type { AppNotification, NoteResult, NotificationPrefs } from "@/lib/notifications/types";
import { listPeopleInMyMeetings } from "@/lib/meetings/data.server";

/** Server Functions can be called directly: inputs are checked here, and the database only ever acts for the signed-in person. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function unreadCountAction(): Promise<number | null> {
  return unreadCount();
}

export async function listNotificationsAction(): Promise<{ ok: true; notifications: AppNotification[]; quiet?: boolean } | { ok: false }> {
  const r = await listNotifications({ limit: 100 });
  return r.ok ? r : { ok: false };
}

/** A Hub note's id, or an Ask Sunny / Ask Bubbles note's ("sunny:<id>"), which is marked read in that app. */
export async function markReadAction(ids: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every(isNoteId)) return { ok: false };
  return { ok: await markRead(ids) };
}

export async function markAllReadAction(): Promise<{ ok: boolean }> {
  return { ok: await markAllRead() };
}

export async function getPrefsAction(): Promise<NotificationPrefs | null> {
  return getPrefs();
}

export async function setPrefAction(kind: string, enabled: boolean): Promise<{ ok: boolean }> {
  if (!isPrefKind(kind) || typeof enabled !== "boolean") return { ok: false };
  return { ok: await setPref(kind, enabled) };
}

/**
 * Sends a note the person approved on the assistant's note card (they pressed Send). Inputs are checked here; the
 * database checks who may send to whom. `ref` is the assistant's draft id, so pressing Send twice never sends twice.
 */
export async function sendNoteAction(meetingKey: string, recipientIds: string[], text: string, ref: string): Promise<NoteResult> {
  if (typeof meetingKey !== "string" || !/^[a-z][a-z-]{0,40}$/.test(meetingKey)) return { ok: false, reason: "invalid" };
  if (!Array.isArray(recipientIds) || recipientIds.length === 0 || recipientIds.length > 10 || !recipientIds.every((i) => typeof i === "string" && UUID.test(i))) return { ok: false, reason: "invalid" };
  if (typeof text !== "string" || !text.trim() || text.length > 500) return { ok: false, reason: "invalid" };
  if (typeof ref !== "string" || !/^[A-Za-z0-9_-]{1,60}$/.test(ref)) return { ok: false, reason: "invalid" };
  return sendNote({ meetingKey, recipientIds, text: text.trim(), ref });
}

/** The people the signed-in person can @-mention in the assistant's chat box (everyone they share a meeting with). */
export async function mentionablePeopleAction(): Promise<{ id: string; name: string }[]> {
  return listPeopleInMyMeetings();
}
