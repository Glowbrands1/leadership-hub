import "server-only";

import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { fixtureMode, getViewer, listMeetingPeople, listMyMeetings } from "@/lib/meetings/data.server";
import { DEFAULT_PREFS, parseNotifications, parsePrefs } from "./logic";
import type { AppNotification, NoteResult, NoteStatus, NotificationPrefs, NotificationsResult, PrefKind } from "./types";

/**
 * In-app notifications, read as the signed-in person through the public.notifications_* functions
 * (the database decides what a person may see: own notes only, and only while they hold the meeting's role).
 * Fixture mode (synthetic, never production) keeps a small in-memory store per fixture viewer.
 */

type FixtureStore = { notes: Map<string, AppNotification[]>; prefs: Map<string, NotificationPrefs> };
const g = globalThis as unknown as { __notificationsFixtureStore?: FixtureStore };

function seed(viewerId: string): AppNotification[] {
  const base = Date.parse("2026-11-01T15:00:00Z");
  const at = (minAgo: number) => new Date(base - minAgo * 60_000).toISOString();
  const n = (i: number, kind: AppNotification["kind"], key: string, name: string, item: string, excerpt: string, actor: string, min: number, read = false, count = 1): AppNotification => ({
    id: `00000000-0000-4000-8000-${viewerId.length.toString(16).padStart(4, "0")}0000000${i}`,
    kind, meeting_key: key, meeting_name: name, item_id: item, excerpt, actor_id: null, actor_name: actor, count,
    created_at: at(min), updated_at: at(min), read_at: read ? at(min - 1) : null,
  });
  return [
    n(1, "mention", "leadership", "Leadership L10", "issues:i1", "Can @Sample Person take a look before Monday?", "Pat Example", 5),
    n(2, "todo_assigned", "leadership", "Leadership L10", "todos:t1", "Call the sample vendor", "Sam Sample", 90, false, 2),
    n(3, "recap_saved", "leadership", "Leadership L10", "r1", "Recap saved: 2 attended, average rating 9", "Pat Example", 60 * 26, true),
    n(4, "rock_changed", "stc-dm", "STC DM L10", "rocks:k2", "Sample rock for Marissa: status is now off-track", "Sam Sample", 30),
  ];
}

function store(): FixtureStore {
  return (g.__notificationsFixtureStore ??= { notes: new Map(), prefs: new Map() });
}

async function fixtureNotes(): Promise<AppNotification[]> {
  const viewer = await getViewer();
  const s = store();
  if (!s.notes.has(viewer.id)) s.notes.set(viewer.id, seed(viewer.id));
  // Same rule as the database: only notes of meetings the person can open.
  const mine = await listMyMeetings();
  const allowed = new Set(mine.ok ? mine.meetings.map((m) => m.key) : []);
  return s.notes.get(viewer.id)!.filter((n) => allowed.has(n.meeting_key));
}

export async function listNotifications(opts: { limit?: number; unreadOnly?: boolean } = {}): Promise<NotificationsResult> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  if (fixtureMode()) {
    const all = (await fixtureNotes()).filter((n) => !opts.unreadOnly || !n.read_at);
    return { ok: true, notifications: [...all].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, limit) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("notifications_list", { p_limit: limit, p_unread_only: !!opts.unreadOnly });
  const parsed = error ? null : parseNotifications(data);
  return parsed ? { ok: true, notifications: parsed } : { ok: false, reason: "unavailable" };
}

export async function unreadCount(): Promise<number | null> {
  if (fixtureMode()) return (await fixtureNotes()).filter((n) => !n.read_at).length;
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("notifications_unread_count");
  return error || typeof data !== "number" ? null : data;
}

/** Marks the given notes read (yours only). Returns false when it could not be done. */
export async function markRead(ids: string[]): Promise<boolean> {
  if (fixtureMode()) {
    const set = new Set(ids);
    const now = new Date().toISOString();
    for (const n of await fixtureNotes()) if (set.has(n.id) && !n.read_at) n.read_at = now;
    return true;
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { error } = await supabase.rpc("notifications_mark_read", { p_ids: ids });
  return !error;
}

export async function markAllRead(): Promise<boolean> {
  if (fixtureMode()) {
    const now = new Date().toISOString();
    for (const n of await fixtureNotes()) if (!n.read_at) n.read_at = now;
    return true;
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { error } = await supabase.rpc("notifications_mark_all_read");
  return !error;
}

export async function getPrefs(): Promise<NotificationPrefs | null> {
  if (fixtureMode()) {
    const viewer = await getViewer();
    return { ...DEFAULT_PREFS, ...store().prefs.get(viewer.id) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("notification_prefs_get");
  return error ? null : parsePrefs(data);
}

export async function setPref(kind: PrefKind, enabled: boolean): Promise<boolean> {
  if (fixtureMode()) {
    const viewer = await getViewer();
    store().prefs.set(viewer.id, { ...DEFAULT_PREFS, ...store().prefs.get(viewer.id), [kind]: enabled });
    return true;
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { error } = await supabase.rpc("notification_prefs_set", { p_kind: kind, p_enabled: enabled });
  return !error;
}

/* ── Notes (kind "message") ────────────────────────────────────────────── */

const NOTE_STATUSES: readonly NoteStatus[] = ["sent", "already_sent", "not_in_meeting", "muted", "self"];

/**
 * Sends a short note to each recipient as the signed-in person (public.send_note). The database decides everything:
 * the sender and each recipient must be able to open the meeting, notes are plain text up to 500 characters, at most
 * 10 people per note and 30 notes an hour, and the same `ref` is never delivered twice to the same person.
 * Fixture mode (synthetic, never production) applies the same rules to the in-memory store.
 */
export async function sendNote(input: { meetingKey: string; recipientIds: string[]; text: string; ref: string }): Promise<NoteResult> {
  if (fixtureMode()) return fixtureSendNote(input);
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "unavailable" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("send_note", { p_meeting_key: input.meetingKey, p_recipients: input.recipientIds, p_text: input.text, p_ref: input.ref });
  if (error) {
    if (error.code === "54000") return { ok: false, reason: "limit" };
    if (error.code === "42501") return { ok: false, reason: "forbidden" };
    if (error.code === "22023") return { ok: false, reason: "invalid" };
    return { ok: false, reason: "unavailable" };
  }
  if (!Array.isArray(data)) return { ok: false, reason: "unavailable" };
  const results = data.flatMap((r: unknown) => {
    const o = r as { recipient?: unknown; name?: unknown; status?: unknown };
    return typeof o.recipient === "string" && NOTE_STATUSES.includes(o.status as NoteStatus)
      ? [{ id: o.recipient, name: typeof o.name === "string" ? o.name : "Someone", status: o.status as NoteStatus }]
      : [];
  });
  return { ok: true, results };
}

async function fixtureSendNote({ meetingKey, recipientIds, text, ref }: { meetingKey: string; recipientIds: string[]; text: string; ref: string }): Promise<NoteResult> {
  const viewer = await getViewer();
  const mine = await listMyMeetings();
  const meeting = mine.ok ? mine.meetings.find((m) => m.key === meetingKey) : undefined;
  if (!meeting) return { ok: false, reason: "forbidden" };
  const body = text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (!body || body.length > 500 || recipientIds.length === 0 || recipientIds.length > 10) return { ok: false, reason: "invalid" };
  const people = await listMeetingPeople(meetingKey);
  const item = `note:${viewer.id}:${ref}`;
  const s = store();
  const results = [...new Set(recipientIds)].map((id) => {
    const person = people.find((p) => p.id === id);
    const name = person?.name ?? "Someone";
    if (id === viewer.id) return { id, name, status: "self" as const };
    if (!person) return { id, name, status: "not_in_meeting" as const };
    if (!s.notes.has(id)) s.notes.set(id, seed(id));
    const theirs = s.notes.get(id)!;
    if (theirs.some((n) => n.kind === "message" && n.item_id === item)) return { id, name, status: "already_sent" as const };
    if (s.prefs.get(id)?.message === false) return { id, name, status: "muted" as const };
    const now = new Date().toISOString();
    theirs.unshift({
      id: crypto.randomUUID(), kind: "message", meeting_key: meetingKey, meeting_name: meeting.name, item_id: item, excerpt: body,
      actor_id: viewer.id, actor_name: viewer.name, count: 1, created_at: now, updated_at: now, read_at: null,
    });
    return { id, name, status: "sent" as const };
  });
  return { ok: true, results };
}
