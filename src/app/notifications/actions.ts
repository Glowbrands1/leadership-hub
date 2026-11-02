"use server";

import { isPrefKind } from "@/lib/notifications/logic";
import { getPrefs, listNotifications, markAllRead, markRead, setPref, unreadCount } from "@/lib/notifications/data.server";
import type { AppNotification, NotificationPrefs } from "@/lib/notifications/types";

/** Server Functions can be called directly: inputs are checked here, and the database only ever acts for the signed-in person. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function unreadCountAction(): Promise<number | null> {
  return unreadCount();
}

export async function listNotificationsAction(): Promise<{ ok: true; notifications: AppNotification[] } | { ok: false }> {
  const r = await listNotifications({ limit: 100 });
  return r.ok ? r : { ok: false };
}

export async function markReadAction(ids: string[]): Promise<{ ok: boolean }> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every((i) => typeof i === "string" && UUID.test(i))) return { ok: false };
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
