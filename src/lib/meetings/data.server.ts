import "server-only";

import { cookies } from "next/headers";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { FULL_NAMES, MEMBERS, isMeetingKey, orderMeetings } from "./config";
import { additionsFrom, ONLY_ACCESS_MESSAGE, removalsFrom, type Additions, type Removals } from "./removals";
import { fixtureDeleteRecap, fixtureEnd, fixtureStore, FIXTURE_MEETINGS } from "./fixture";
import type { LoadedMeeting, MeetingInfo, RecapInput, RecapRow } from "./types";

/**
 * Reads and saves meetings as the signed-in person, through the role-checked functions
 * public.l10_my_meetings / l10_load_meeting / l10_save_meeting. No service key is used
 * and no browser Supabase client exists: the database decides who may see or save what.
 */
export type Unavailable = { ok: false; reason: "not-configured" | "unavailable" };

/** Synthetic fixture mode: only when asked for, and never on a production deployment. */
export function fixtureMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.MEETINGS_DATA_SOURCE === "fixture" && env.VERCEL_ENV !== "production";
}

export async function listMyMeetings(): Promise<{ ok: true; meetings: MeetingInfo[] } | Unavailable> {
  if (fixtureMode()) {
    // The synthetic "manager" viewer is a member of one meeting only (the database does this for real people).
    const manager = (await cookies()).get("fixture-viewer")?.value === "manager";
    return { ok: true, meetings: orderMeetings(manager ? FIXTURE_MEETINGS.filter((m) => m.key === "stc-dm") : FIXTURE_MEETINGS) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_my_meetings");
  if (error || !Array.isArray(data)) return { ok: false, reason: "unavailable" };
  return { ok: true, meetings: orderMeetings(data as MeetingInfo[]) };
}

/** Nothing saved yet comes back as version 0 with an empty document. */
export async function loadMeeting(key: string): Promise<{ ok: true; loaded: LoadedMeeting } | Unavailable> {
  if (fixtureMode()) {
    // No auto-save here either: the database's schedule was removed in 20270104120000 ("no it shouldn auto end").
    return { ok: true, loaded: fixtureStore().meetings.get(key) ?? { version: 0, updatedAt: null, doc: {} } };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_load_meeting", { p_meeting_key: key });
  if (error) return { ok: false, reason: "unavailable" };
  if (!data) return { ok: true, loaded: { version: 0, updatedAt: null, doc: {} } };
  const row = data as { version: number; updated_at: string | null; data: Record<string, unknown> };
  return { ok: true, loaded: { version: row.version, updatedAt: row.updated_at, doc: row.data ?? {} } };
}

export type SaveOutcome =
  | { ok: true; version: number; updatedAt: string }
  | { ok: false; kind: "stale"; latest: LoadedMeeting }
  | { ok: false; kind: "forbidden" | "invalid" | "unavailable"; message: string };

export async function saveMeeting(key: string, expectedVersion: number, doc: Record<string, unknown>): Promise<SaveOutcome> {
  if (fixtureMode()) {
    const store = fixtureStore();
    const current = store.meetings.get(key);
    const currentVersion = current?.version ?? 0;
    if (currentVersion !== expectedVersion) {
      return { ok: false, kind: "stale", latest: current ?? { version: 0, updatedAt: null, doc: {} } };
    }
    const updatedAt = new Date().toISOString();
    // The replaced version goes to history, as the database does; the signed-in person is the saver of the new one.
    if (current) store.history.set(key, [...(store.history.get(key) ?? []), { version: current.version, savedAt: current.updatedAt ?? updatedAt, savedByName: store.currentBy.get(key) ?? null, doc: current.doc }]);
    store.currentBy.set(key, (await getViewer()).name);
    store.meetings.set(key, { version: currentVersion + 1, updatedAt, doc });
    return { ok: true, version: currentVersion + 1, updatedAt };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_save_meeting", { p_meeting_key: key, p_expected_version: expectedVersion, p_data: doc });
  if (!error) {
    const row = data as { version: number; updated_at: string };
    return { ok: true, version: row.version, updatedAt: row.updated_at };
  }
  if (error.code === "L1001") {
    const latest = await loadMeeting(key);
    if (latest.ok) return { ok: false, kind: "stale", latest: latest.loaded };
    return { ok: false, kind: "unavailable", message: "Someone else saved first, and the newer version could not be loaded." };
  }
  if (error.code === "42501") return { ok: false, kind: "forbidden", message: "You do not have access to save this meeting." };
  if (error.code === "22023") return { ok: false, kind: "invalid", message: "This meeting could not be saved (it may be too large)." };
  return { ok: false, kind: "unavailable", message: "The save did not go through. Your changes are still on this page." };
}

export type EndOutcome = { ok: true; created: boolean } | { ok: false; kind: "forbidden" | "invalid" | "unavailable"; message: string };

/** Saves the recap for one meeting session. Saving the same session twice saves it once. */
export async function endMeeting(key: string, input: RecapInput): Promise<EndOutcome> {
  if (fixtureMode()) {
    const res = fixtureEnd(fixtureStore(), key, input);
    return { ok: true, created: res.created };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_end_meeting", {
    p_meeting_key: key,
    p_session_id: input.sessionId,
    p_cascade: input.cascade,
    p_rating_avg: input.ratingAvg,
    p_duration_seconds: Math.round(input.durationSeconds),
    p_attendees: input.attendees,
    p_open_todos: input.openTodos,
    p_resolved_issues: input.resolvedIssues,
    // Only when there are notes, so a recap without any is the same call as before 20261205120000_l10_recap_notes.
    ...(input.notes ? { p_notes: input.notes } : {}),
    ...(typeof input.todosDone === "number" && typeof input.todosTotal === "number" ? { p_todos_done: input.todosDone, p_todos_total: input.todosTotal } : {}),
  });
  if (!error) return { ok: true, created: (data as { created: boolean }).created };
  if (error.code === "42501") return { ok: false, kind: "forbidden", message: "You do not have access to end this meeting." };
  if (error.code === "22023") return { ok: false, kind: "invalid", message: "The recap could not be saved (check the ratings and length)." };
  return { ok: false, kind: "unavailable", message: "The recap was not saved. Nothing was lost: try again." };
}

export async function listRecaps(key: string | null): Promise<{ ok: true; recaps: RecapRow[] } | Unavailable> {
  if (fixtureMode()) {
    const mine = await listMyMeetings();
    const allowed = new Set(mine.ok ? mine.meetings.map((m) => m.key) : []);
    return { ok: true, recaps: fixtureStore().recaps.filter((r) => !r.deleted_at && allowed.has(r.meeting_key) && (!key || r.meeting_key === key)) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_list_recaps", { p_meeting_key: key, p_limit: 100 });
  if (error || !Array.isArray(data)) return { ok: false, reason: "unavailable" };
  return { ok: true, recaps: data as RecapRow[] };
}

/**
 * Whether the signed-in person is a hub admin (role hub_admin), to show admin-only controls. The database checks the
 * role again on every admin call, so this only decides what is shown. Fixture mode: the default fixture viewer is an
 * admin; a fixture-viewer cookie other than "admin" is not.
 */
export async function viewerIsHubAdmin(): Promise<boolean> {
  if (fixtureMode()) {
    const who = (await cookies()).get("fixture-viewer")?.value;
    return !who || who === "admin";
  }
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) && data.includes("hub_admin");
}

/** Who has been taken off the meetings this person may open; null when it cannot be read (the full lists then show). */
export async function loadRemovals(): Promise<Removals | null> {
  if (fixtureMode()) return {};
  const config = supabaseConfig(process.env);
  if (!config) return null;
  try {
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("l10_attendee_removals");
    return error ? null : removalsFrom(data);
  } catch {
    return null;
  }
}

/** Who has been put on the meetings this person may open from the People page; none when it cannot be read. */
export async function loadAdditions(): Promise<Additions> {
  if (fixtureMode()) return {};
  const config = supabaseConfig(process.env);
  if (!config) return {};
  try {
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("l10_attendee_additions");
    return error ? {} : additionsFrom(data);
  } catch {
    return {};
  }
}

/** Attendees whose only active role is this meeting (a hub admin sees all, anyone else only themselves); null when unreadable. */
export async function loadOnlyAccess(key: string): Promise<string[] | null> {
  if (fixtureMode()) return [];
  const config = supabaseConfig(process.env);
  if (!config) return null;
  try {
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("l10_attendees_only_access", { p_meeting_key: key });
    return error || !Array.isArray(data) ? null : data.filter((n): n is string => typeof n === "string");
  } catch {
    return null;
  }
}

/** Archived meetings (the database lists them to hub admins only). */
export async function listArchivedMeetings(): Promise<{ key: string; name: string }[]> {
  if (fixtureMode()) return [];
  const config = supabaseConfig(process.env);
  if (!config) return [];
  try {
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("l10_archived_meetings");
    return error || !Array.isArray(data) ? [] : data.map((m: { key: string; name: string }) => ({ key: m.key, name: m.name }));
  } catch {
    return [];
  }
}

export type ChangeOutcome = { ok: true } | { ok: false; message: string };

async function change(fn: string, args: Record<string, unknown>, refused: string): Promise<ChangeOutcome> {
  if (fixtureMode()) return { ok: false, message: "Not available with sample data." };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, message: "The meetings database is not connected." };
  const supabase = await createRequestClient(config);
  const { error } = await supabase.rpc(fn, args);
  if (!error) return { ok: true };
  if (error.code === "L1001") return { ok: false, message: ONLY_ACCESS_MESSAGE };
  if (error.code === "42501") return { ok: false, message: refused };
  if (error.code === "22023") return { ok: false, message: "That change is not possible: a meeting needs at least one person." };
  return { ok: false, message: "That did not go through. Nothing was changed: try again." };
}

/** Takes a person off a meeting, or puts them back. The database decides who may (admins; anyone for themselves). */
export const setAttendeeRemoved = (key: string, name: string, removed: boolean) =>
  change("l10_set_attendee_removed", { p_meeting_key: key, p_name: name, p_removed: removed }, "Only a Hub admin can change who is on this meeting.");

/** Archives a meeting (it opens for nobody, nothing is deleted) or restores it. Hub admins only. */
export const setMeetingArchived = (key: string, archived: boolean) =>
  change("l10_set_meeting_archived", { p_meeting_key: key, p_archived: archived }, "Only a Hub admin can archive or restore a meeting.");

export type DeleteOutcome = { ok: true; already: boolean } | { ok: false; kind: "forbidden" | "invalid" | "unavailable"; message: string };

/** Soft-deletes one recap (hub admins only; the database enforces it). Deleting it again changes nothing. */
export async function deleteRecap(id: string): Promise<DeleteOutcome> {
  if (fixtureMode()) {
    const res = fixtureDeleteRecap(fixtureStore(), id);
    return res.ok ? { ok: true, already: res.already } : { ok: false, kind: "invalid", message: "That recap no longer exists." };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, kind: "unavailable", message: "The meetings database is not connected." };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_delete_recap", { p_id: id });
  if (!error) return { ok: true, already: (data as { already?: boolean } | null)?.already === true };
  if (error.code === "42501") return { ok: false, kind: "forbidden", message: "Only hub admins can delete recaps." };
  if (error.code === "22023" || error.code === "22P02") return { ok: false, kind: "invalid", message: "That recap no longer exists." };
  if (error.code === "PGRST202" || error.code === "42883") return { ok: false, kind: "unavailable", message: "Deleting recaps is not switched on yet: the database change has not been applied." };
  return { ok: false, kind: "unavailable", message: "The recap was not deleted. Nothing changed: try again." };
}

/** The signed-in person, as the meeting clock identifies the leader. Never used to decide access (the database does). */
export type Viewer = { id: string; label: string; /** First name for "Signed in as …" (sign-in profile name, else the email). */ name: string };

export async function getViewer(): Promise<Viewer> {
  if (fixtureMode()) {
    // Browser checks can be a second person by setting the fixture-viewer cookie (fixture mode only).
    const who = (await cookies()).get("fixture-viewer")?.value;
    // A member's first name signs in as that member's id from listMeetingPeople, so votes and the member list agree.
    if (who && who in FULL_NAMES) return { id: fixturePersonId(who), label: `${who}@example.com`, name: who };
    return who ? { id: `fixture-${who}`, label: `${who}@example.com`, name: who } : { id: "fixture-user", label: "fixture@example.com", name: "fixture" };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { id: "anonymous", label: "Someone", name: "Someone" };
  const supabase = await createRequestClient(config);
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return { id: "anonymous", label: "Someone", name: "Someone" };
  const full = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  return { id: user.id, label: user.email ?? "A teammate", name: full.split(/\s+/)[0] || user.email || "A teammate" };
}

/** Fixture mode only: a made-up id per member, the same in every meeting (like a real sign-in id). */
const fixturePersonId = (first: string) => `00000000-0000-4000-8000-${String(Object.keys(FULL_NAMES).indexOf(first) + 1).padStart(12, "0")}`;

/**
 * The people who can open a meeting, for the @-picker and for showing mentions as names (public.l10_meeting_people:
 * only someone who can open the meeting may ask). Returns an empty list when it cannot be read: the fields then
 * stay plain and mentions show as plain text. Fixture mode (synthetic, never production): the meeting's members
 * from the config, with made-up ids.
 */
export async function listMeetingPeople(key: string): Promise<{ id: string; name: string }[]> {
  return (await loadMeetingPeople(key)).people;
}

/**
 * The same list, and whether it could be read: the meeting page says "Couldn't load the people list" when it could not,
 * instead of quietly showing no @-names and no "(you)" rating row (24 Nov 2026). No config is not a failure.
 */
export async function loadMeetingPeople(key: string): Promise<{ ok: boolean; people: { id: string; name: string }[] }> {
  if (fixtureMode()) {
    if (!isMeetingKey(key)) return { ok: true, people: [] };
    return { ok: true, people: MEMBERS[key].map((first) => ({ id: fixturePersonId(first), name: FULL_NAMES[first] ?? first })) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: true, people: [] };
  try {
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("l10_meeting_people", { p_meeting_key: key });
    if (error || !Array.isArray(data)) return { ok: false, people: [] };
    return {
      ok: true,
      people: data.flatMap((r: unknown) => {
        const o = r as { id?: unknown; name?: unknown };
        return typeof o.id === "string" && typeof o.name === "string" && o.name.trim() ? [{ id: o.id, name: o.name }] : [];
      }),
    };
  } catch {
    return { ok: false, people: [] };
  }
}

/**
 * Everyone the signed-in person shares a meeting with (the union of their meetings' member lists), without the person
 * themselves, by name. For the Leadership Assistant's @-picker. Names only, never emails; empty when unreadable.
 */
export async function listPeopleInMyMeetings(): Promise<{ id: string; name: string }[]> {
  const mine = await listMyMeetings();
  if (!mine.ok) return [];
  const [viewer, lists] = await Promise.all([getViewer(), Promise.all(mine.meetings.map((m) => listMeetingPeople(m.key)))]);
  const byId = new Map<string, { id: string; name: string }>();
  for (const list of lists) for (const p of list) if (p.id !== viewer.id && !byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/* ── Version history ───────────────────────────────────────────────────── */

export interface HistoryRow {
  version: number;
  savedAt: string;
  savedByName: string | null;
  isCurrent: boolean;
  /** Written by the Lovable import (or its starter data), not by a person. */
  isImport: boolean;
  /** The import marker: "lovable" for the real import, "lovable-starter-data" for the placeholder. */
  source: string | null;
  bytes: number;
}

/** Every saved version of a meeting, newest first, without the documents. `beforeVersion` pages backwards. */
export async function listHistory(key: string, limit = 25, beforeVersion?: number): Promise<{ ok: true; rows: HistoryRow[] } | Unavailable> {
  if (fixtureMode()) {
    const store = fixtureStore();
    const current = store.meetings.get(key);
    const all = [
      ...(store.history.get(key) ?? []).map((h) => ({ version: h.version, savedAt: h.savedAt, savedByName: h.savedByName, isCurrent: false, doc: h.doc })),
      ...(current ? [{ version: current.version, savedAt: current.updatedAt ?? "", savedByName: store.currentBy.get(key) ?? null, isCurrent: true, doc: current.doc }] : []),
    ].sort((a, b) => a.version - b.version);
    const rows = all
      .map((v, i) => {
        const marker = (v.doc._source as { from?: unknown } | undefined)?.from ?? v.doc.source;
        const src = typeof marker === "string" ? marker : null;
        const prevHas = i > 0 && !!all[i - 1].doc._source;
        return { version: v.version, savedAt: v.savedAt, savedByName: v.savedByName, isCurrent: v.isCurrent, isImport: v.savedByName === null && src !== null && !prevHas, source: src, bytes: JSON.stringify(v.doc).length };
      })
      .filter((r) => beforeVersion === undefined || r.version < beforeVersion)
      .sort((a, b) => b.version - a.version)
      .slice(0, limit);
    return { ok: true, rows };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_history_list", { p_meeting_key: key, p_limit: limit, p_before_version: beforeVersion ?? null });
  if (error || !Array.isArray(data)) return { ok: false, reason: "unavailable" };
  type Row = { version: number; saved_at: string; saved_by_name: string | null; is_current: boolean; is_import: boolean; source: string | null; bytes: number };
  return { ok: true, rows: (data as Row[]).map((r) => ({ version: r.version, savedAt: r.saved_at, savedByName: r.saved_by_name, isCurrent: r.is_current, isImport: r.is_import, source: r.source, bytes: r.bytes })) };
}

/** Documents for versions `from`..`to` (at most 31), keyed by version. Missing or not permitted versions are simply absent. */
export async function getVersionRange(key: string, from: number, to: number): Promise<{ ok: true; docs: Map<number, Record<string, unknown>> } | Unavailable> {
  if (fixtureMode()) {
    const store = fixtureStore();
    const docs = new Map<number, Record<string, unknown>>();
    for (const h of store.history.get(key) ?? []) if (h.version >= from && h.version <= to) docs.set(h.version, h.doc);
    const cur = store.meetings.get(key);
    if (cur && cur.version >= from && cur.version <= to) docs.set(cur.version, cur.doc);
    return { ok: true, docs };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_history_range", { p_meeting_key: key, p_from_version: from, p_to_version: to });
  if (error || !Array.isArray(data)) return { ok: false, reason: "unavailable" };
  return { ok: true, docs: new Map((data as { version: number; data: Record<string, unknown> }[]).map((r) => [r.version, r.data ?? {}])) };
}

/** One old (or current) version's document, or null when there is no such version or no access. */
export async function getVersion(key: string, version: number): Promise<{ ok: true; doc: Record<string, unknown> | null } | Unavailable> {
  if (fixtureMode()) {
    const r = await getVersionRange(key, version, version);
    return r.ok ? { ok: true, doc: r.docs.get(version) ?? null } : r;
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_history_get", { p_meeting_key: key, p_version: version });
  if (error) return { ok: false, reason: "unavailable" };
  return { ok: true, doc: data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null };
}
