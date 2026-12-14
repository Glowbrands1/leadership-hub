import "server-only";

import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { fixtureMode, getViewer, listMeetingPeople, listMyMeetings } from "@/lib/meetings/data.server";
import { DEFAULT_PREFS, parseNotifications, parsePrefs } from "./logic";
import { APP_BELLS, isAppBellViewer, isQuietBell, mergeBells, parseAppBell, mergedUnread, splitNoteIds, type AppBell } from "./app-bells";
import { appBellConnected, askAppBell, type AppBellAction } from "@/lib/partner/app-bell.server";
import type { AppNotification, NoteResult, NoteStatus, NotificationPrefs, NotificationsResult, PrefKind } from "./types";

/**
 * In-app notifications, read as the signed-in person through the public.notifications_* functions
 * (the database decides what a person may see: own notes only, and only while they hold the meeting's role).
 * Fixture mode (synthetic, never production) keeps a small in-memory store per fixture viewer.
 *
 * The person's Ask Sunny and Ask Bubbles notes are added to the list and the count, and reading one here reads it
 * there (Pau, 11 Dec 2026: "she gets notified in 1 app and syncs"; `app-bells.ts`). Only for a signed-in person with a
 * confirmed email, which is all each app is told; never in fixture mode.
 */

/**
 * The signed-in person's confirmed email, the only thing the apps are asked about (null otherwise), and whether theirs
 * is a hub admin's quiet bell.
 */
async function bellViewer(config: { url: string; key: string }): Promise<{ email: string | null; quiet: boolean }> {
  const supabase = await createRequestClient(config);
  const [{ data }, roles] = await Promise.all([supabase.auth.getUser(), supabase.rpc("hub_my_roles")]);
  const user = data.user;
  const quiet = !roles.error && isQuietBell(roles.data);
  // Only AI Training reviewers (11 Dec 2026: this was asked for the reviewer, so she need not open the apps to review).
  // Everyone else's bell is the Hub's alone, as before.
  if (roles.error || !isAppBellViewer(roles.data)) return { email: null, quiet };
  return { email: user?.email && user.email_confirmed_at ? user.email.trim().toLowerCase() : null, quiet };
}

async function bellEmail(config: { url: string; key: string }): Promise<string | null> {
  return (await bellViewer(config)).email;
}

/** Each connected app's bell for this person, after the action; an app that is off, down or has no account is left out. */
async function appBells(email: string | null, action: AppBellAction = { action: "list" }): Promise<AppBell[]> {
  if (!email) return [];
  const answers = await Promise.all(APP_BELLS.map((source) => askAppBell(source, email, action)));
  return answers.filter((b): b is AppBell => b !== null);
}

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

/**
 * Fixture mode only (synthetic, never production): an example Ask Sunny and Ask Bubbles bell, as each app would answer
 * an AI Training reviewer, so the bell's app notes can be seen and tried without either app. Invented people.
 */
const fixtureAppRead = new Set<string>();
function fixtureAppBells(): AppBell[] {
  const item = (id: string, kind: string, title: string, body: string, path: string, at: string) => ({
    id, kind, title, body, path, createdAt: at, readAt: fixtureAppRead.has(id) ? at : null, pinned: false,
  });
  const sunny = parseAppBell({ app: "Ask Sunny", account: true, items: [
    item("11111111-1111-4111-8111-000000000001", "ai_training_submission", "Rowan Fielding submitted their work", "Lesson 3: ChatGPT for everyday work", "/ai-training/manage?tab=submissions", "2026-11-01T14:58:00.000Z"),
    item("11111111-1111-4111-8111-000000000002", "woven_termination", "Someone was terminated", "Not shown in the Hub", "/", "2026-11-01T14:57:00.000Z"),
  ] }, "sunny", "https://ask-sunny.example");
  const bubbles = parseAppBell({ app: "Ask Bubbles", account: true, items: [
    item("22222222-2222-4222-8222-000000000001", "ai_training_resubmission", "Juno Marsh resubmitted their work", "Lesson 2: Writing great prompts", "/ai-training/manage?tab=submissions", "2026-11-01T14:40:00.000Z"),
  ] }, "bubbles", "https://ask-bubbles.example");
  return [sunny, bubbles].filter((b): b is AppBell => b !== null);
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
    const { notes } = mergeBells(await fixtureNotes(), fixtureAppBells(), limit);
    return { ok: true, notifications: notes.filter((n) => !opts.unreadOnly || !n.read_at) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const [hub, { bells, quiet }] = await Promise.all([
    supabase.rpc("notifications_list", { p_limit: limit, p_unread_only: !!opts.unreadOnly }),
    bellViewer(config).then(async (v) => ({ bells: await appBells(v.email), quiet: v.quiet })),
  ]);
  const parsed = hub.error ? null : parseNotifications(hub.data);
  if (!parsed) return { ok: false, reason: "unavailable" };
  const { notes } = mergeBells(parsed, bells, limit);
  return { ok: true, notifications: opts.unreadOnly ? notes.filter((n) => !n.read_at) : notes, ...(quiet ? { quiet } : {}) };
}

export async function unreadCount(): Promise<number | null> {
  if (fixtureMode()) return (await fixtureNotes()).filter((n) => !n.read_at).length + mergedUnread(0, [], fixtureAppBells());
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  const email = await bellEmail(config);
  const [count, unreadHub, bells] = await Promise.all([
    supabase.rpc("notifications_unread_count"),
    // Only needed to leave out the Hub's own notes that an app's note stands in for (`mergeBells`).
    email ? supabase.rpc("notifications_list", { p_limit: 200, p_unread_only: true }) : Promise.resolve({ data: [], error: null }),
    appBells(email),
  ]);
  if (count.error || typeof count.data !== "number") return null;
  const { hidden } = mergeBells(unreadHub.error ? [] : (parseNotifications(unreadHub.data) ?? []), bells);
  return mergedUnread(count.data, hidden, bells);
}

/**
 * Marks the given notes read (yours only): the Hub's own here, and an Ask Sunny / Ask Bubbles note in its app. Returns
 * false when any of it could not be done.
 */
export async function markRead(ids: string[]): Promise<boolean> {
  const split = splitNoteIds(ids);
  if (fixtureMode()) {
    const set = new Set(ids);
    const now = new Date().toISOString();
    for (const n of await fixtureNotes()) if (set.has(n.id) && !n.read_at) n.read_at = now;
    for (const appIds of Object.values(splitNoteIds(ids).apps)) for (const id of appIds ?? []) fixtureAppRead.add(id);
    return true;
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const email = await bellEmail(config);
  const [hub, ...apps] = await Promise.all([
    split.hub.length ? supabase.rpc("notifications_mark_read", { p_ids: split.hub }) : Promise.resolve({ error: null }),
    ...APP_BELLS.flatMap((source) => {
      const appIds = split.apps[source];
      if (!appIds?.length) return [];
      if (!email || !appBellConnected(source)) return [Promise.resolve(false)];
      return [askAppBell(source, email, { action: "read", ids: appIds }).then((b) => b !== null)];
    }),
  ]);
  return !hub.error && apps.every(Boolean);
}

export async function markAllRead(): Promise<boolean> {
  if (fixtureMode()) {
    const now = new Date().toISOString();
    for (const n of await fixtureNotes()) if (!n.read_at) n.read_at = now;
    for (const b of fixtureAppBells()) for (const i of b.items) fixtureAppRead.add(i.id);
    return true;
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const email = await bellEmail(config);
  // Everything in each app too; an app the person has no account in, or that is not connected, is left alone.
  const [hub] = await Promise.all([supabase.rpc("notifications_mark_all_read"), appBells(email, { action: "read_all" })]);
  return !hub.error;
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
