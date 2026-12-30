import { z } from "zod";
import { makeAppTools, type AppLoaders } from "@/lib/assistant/app-tools";
import { MAX_FILES_PER_MESSAGE, MAX_FILE_BYTES, MAX_OUTPUT_TOKENS, MAX_STEPS, MODELS, THINKING, WEB_TOOLS, effortFor, resolveModel } from "@/lib/assistant/config";
import { NOTE_MAX, NOTE_MAX_PEOPLE } from "@/lib/assistant/notes";
import { buildSystemPrompt, centralMinutes, centralToday } from "@/lib/assistant/system";
import { FULL_NAMES, KNOWN_ROLES, MEETING_LEADER, MEMBERS, agendaFor, hasReference, isMeetingKey, sectionHintsFor } from "@/lib/meetings/config";
import { parseNotifications } from "@/lib/notifications/logic";
import type { LoadedMeeting, MeetingInfo, RecapRow } from "@/lib/meetings/types";
import { finishUpload, openFile, prepareUpload, type FilesClient } from "@/lib/meetings/files.server";
import type { PartnerRpc } from "./service.server";
import { additionsFrom, listedNames, removalsFrom, type Additions, type Removals } from "@/lib/meetings/removals";
import { sendIssue } from "@/lib/meetings/send-issue";
import { meetingEvents } from "@/lib/calendar/meetings";
import { validRange } from "@/lib/calendar/range";
import { reminderEvents } from "@/lib/calendar/reminders";
import { OCCURRENCE_INPUT, SCHEDULE_INPUT, meetingDetails } from "@/lib/calendar/schedules";

/**
 * The partner API's operations (POST /api/partner/l10, after the signature check). Every operation acts for ONE
 * person, named by the email in the signed request, through the l10_partner_* database functions, which find that
 * person's Hub account and refuse any meeting off the database allowlist. Nothing here decides access on its own:
 * a database refusal (42501) becomes a plain 404, the same answer as an unknown meeting or an unknown person.
 *
 * Kept free of server-only imports so it can be tested with a fake database (ops.test.ts).
 */

export type OpResult = { status: number; body: Record<string, unknown> };

const email = z.string().trim().min(3).max(254).regex(/^[^\s@]+@[^\s@]+$/);
const key = z.string().regex(/^[a-z][a-z-]{0,40}$/);
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const base = { email, nonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) };

const recap = z.object({
  sessionId: z.string().min(1).max(64),
  cascade: z.string().max(20_000),
  ratingAvg: z.number().min(1).max(10).nullable(),
  durationSeconds: z.number().min(0).max(86_400),
  attendees: z.array(z.unknown()).max(200),
  openTodos: z.array(z.unknown()).max(1000),
  resolvedIssues: z.array(z.unknown()).max(1000),
  /** The meeting's shared notes (20261205120000_l10_recap_notes); absent when there are none. */
  notes: z.string().max(65_536).optional(),
  /** How many of the meeting's to-dos were done, of how many (20261205120000_l10_recap_notes). */
  todosDone: z.number().int().min(0).max(100_000).optional(),
  todosTotal: z.number().int().min(0).max(100_000).optional(),
});

export const REQUEST = z.discriminatedUnion("op", [
  z.object({ op: z.literal("whoami"), ...base }),
  z.object({ op: z.literal("meeting"), key, ...base }),
  z.object({ op: z.literal("load"), key, ...base }),
  z.object({ op: z.literal("save"), key, expectedVersion: z.number().int().min(0), doc: z.record(z.string(), z.unknown()), ...base }),
  z.object({ op: z.literal("end"), key, recap, ...base }),
  z.object({ op: z.literal("recaps"), key, limit: z.number().int().min(1).max(200).optional(), ...base }),
  z.object({ op: z.literal("history-list"), key, limit: z.number().int().min(1).max(100).optional(), before: z.number().int().min(1).optional(), ...base }),
  z.object({ op: z.literal("history-get"), key, version: z.number().int().min(1), ...base }),
  z.object({ op: z.literal("history-range"), key, from: z.number().int().min(1), to: z.number().int().min(1), ...base }),
  z.object({ op: z.literal("notifications-list"), limit: z.number().int().min(1).max(200).optional(), unreadOnly: z.boolean().optional(), ...base }),
  z.object({ op: z.literal("notifications-count"), ...base }),
  z.object({ op: z.literal("notifications-mark-read"), ids: z.array(uuid).min(1).max(200), ...base }),
  z.object({ op: z.literal("notifications-mark-all-read"), ...base }),
  z.object({ op: z.literal("assistant-config"), key, pathname: z.string().regex(/^\/[a-z0-9\-/]{0,60}$/), ...base }),
  z.object({ op: z.literal("assistant-tool"), key, tool: z.enum(["getMeeting", "getMeetingRecaps", "draftNote"]), input: z.record(z.string(), z.unknown()), ...base }),
  z.object({ op: z.literal("restore-version"), key, version: z.number().int().min(1), ...base }),
  // Issue files: the Hub's own prepare / finish / open (src/lib/meetings/files.server.ts) check names, sizes, types,
  // paths and first bytes; these shapes only bound the input.
  z.object({ op: z.literal("file-prepare"), key, issueId: z.string().max(64), name: z.string().max(300), size: z.number(), ...base }),
  z.object({ op: z.literal("file-finish"), key, issueId: z.string().max(64), path: z.string().max(500), name: z.string().max(300), ...base }),
  z.object({ op: z.literal("file-open"), key, path: z.string().max(500), name: z.string().max(300).optional(), ...base }),
  // Upcoming meetings for the partner app's Calendar tab (docs/calendar-design.md §3a): names, dates and times only.
  z.object({ op: z.literal("calendar"), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ...base }),
  z.object({ op: z.literal("meeting-schedules"), ...base }),
  // A hub admin sets a meeting's day, Central time and length from the partner app (20261216120000).
  z.object({ op: z.literal("set-meeting-schedule"), ...SCHEDULE_INPUT.shape, ...base }),
  // "Only this date": one occurrence's time and length, or cancelled (20261217120000).
  z.object({ op: z.literal("set-meeting-occurrence"), ...OCCURRENCE_INPUT.shape, ...base }),
  z.object({ op: z.literal("delete-recap"), id: uuid, ...base }),
  // "Send to meeting" on IDS: copy one issue of `key` onto `to`, both meetings this person may open from this partner.
  z.object({ op: z.literal("send-issue"), key, issueId: z.string().min(1).max(64), to: key, ...base }),
  z.object({ op: z.literal("restore-recap"), id: uuid, ...base }),
  z.object({
    op: z.literal("send-note"),
    key,
    recipientIds: z.array(uuid).min(1).max(NOTE_MAX_PEOPLE),
    text: z.string().trim().min(1).max(NOTE_MAX),
    ref: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
    ...base,
  }),
]);
export type PartnerRequest = z.infer<typeof REQUEST>;

const notFound: OpResult = { status: 404, body: { error: "not_found" } };
const unavailable: OpResult = { status: 503, body: { error: "unavailable" } };

/** A database error as an HTTP answer. 42501 (no access, off the allowlist, unknown person) is a plain 404. */
function fromDbError(code: string | undefined): OpResult {
  if (code === "42501") return notFound;
  if (code === "22023" || code === "22P02") return { status: 400, body: { error: "invalid" } };
  return unavailable;
}

const loadedFrom = (data: unknown): LoadedMeeting => {
  if (!data || typeof data !== "object") return { version: 0, updatedAt: null, doc: {} };
  const row = data as { version: number; updated_at: string | null; data: Record<string, unknown> | null };
  return { version: row.version, updatedAt: row.updated_at, doc: row.data ?? {} };
};

interface Whoami {
  userId: string | null;
  name: string | null;
  /** The Hub's hub_admin role, for showing the Hub's admin-only controls. Every admin action checks again. */
  isHubAdmin: boolean;
  meetings: MeetingInfo[];
}

async function whoami(rpc: PartnerRpc, who: string): Promise<Whoami | null> {
  const { data, error } = await rpc("l10_partner_whoami", { p_email: who });
  if (error || !data || typeof data !== "object") return null;
  const d = data as { user_id: string | null; name: string | null; is_hub_admin?: boolean; meetings: MeetingInfo[] };
  return { userId: d.user_id, name: d.name, isHubAdmin: d.is_hub_admin === true, meetings: Array.isArray(d.meetings) ? d.meetings : [] };
}

/**
 * The fixed, non-data parts of a meeting page that live in the Hub's code rather than the database: who sits in the
 * round-robin, their seat titles, who usually leads it and the agenda. Served so the partner app never has to carry
 * a copy of the Hub's people list.
 */
export function rosterFor(meetingKey: string, removed: readonly string[] = [], added: readonly string[] = []) {
  if (!isMeetingKey(meetingKey)) return null;
  const name = (first: string) => FULL_NAMES[first] ?? first;
  return {
    members: listedNames(MEMBERS[meetingKey].map(name), added, removed).map((full) => ({ first: MEMBERS[meetingKey].find((f) => name(f) === full) ?? full.split(" ")[0], name: full, role: KNOWN_ROLES[full] ?? "" })),
    leader: MEETING_LEADER[meetingKey] ? name(MEETING_LEADER[meetingKey]) : null,
    agenda: agendaFor(meetingKey),
    /** The one-line hint under each section title (the STC DM L10's segue is an AI best practice). */
    hints: sectionHintsFor(meetingKey),
    /** Whether the meeting has the Reference views (Business Plan, Accountability Chart); the STC DM L10 does not. */
    reference: hasReference(meetingKey),
  };
}

const PARTNER_PROMPT = (meeting: MeetingInfo, partnerName: string) => `

You are answering inside ${partnerName}, on the ${meeting.name} page (meeting key "${meeting.key}"), not in the Leadership Hub itself. Here the Hub's tools are getMeeting, getMeetingRecaps and draftNote, all for ${meeting.name} only, plus web search and web fetch. draftNote works exactly as described above, but only for the people in ${meeting.name}: the person presses Send on the card and the note arrives in the recipients' bell in the Leadership Hub and in ${partnerName}. "Open as document", web search and fetch, and attached images and PDFs work here as described above. Every other tool named above (Salon Details, reports, the Quarterly Tracker) is only in the Leadership Hub, unless ${partnerName} lists its own tools for that data below: when someone needs one that is not available here, say so in one line and suggest opening the meeting in the Leadership Hub. Default to "${meeting.key}" whenever a tool asks for a meeting.`;

const PARTNER_NAMES: Record<string, string> = { "ask-sunny": "Ask Sunny", "ask-bubbles": "Ask Bubbles" };

/** Who is off this partner's meetings; none when it cannot be read. */
const removalsOf = async (rpc: PartnerRpc, who: string): Promise<Removals> => {
  const r = await rpc("l10_partner_attendee_removals", { p_email: who });
  return r?.error ? {} : removalsFrom(r?.data);
};

/** Who was put on this partner's meetings from the People page; none when it cannot be read. */
const additionsOf = async (rpc: PartnerRpc, who: string): Promise<Additions> => {
  const r = await rpc("l10_partner_attendee_additions", { p_email: who });
  return r?.error ? {} : additionsFrom(r?.data);
};

/** The partner's own loaders for the Hub's assistant tools: the same tools, limited to what this person may open here. */
export function partnerLoaders(rpc: PartnerRpc, who: string): AppLoaders {
  const notHere = { ok: false as const, reason: "This is only available in the Leadership Hub itself, not from this app." };
  return {
    listMeetings: async () => {
      const w = await whoami(rpc, who);
      return w ? { ok: true, meetings: w.meetings } : { ok: false, reason: "unavailable" };
    },
    loadMeeting: async (k) => {
      const { data, error } = await rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: k });
      if (error) return { ok: false, reason: error.code === "42501" ? "forbidden" : "unavailable" };
      return { ok: true, loaded: loadedFrom(data) };
    },
    listRecaps: async (k) => {
      if (!k) return { ok: false, reason: "forbidden" };
      const { data, error } = await rpc("l10_partner_list_recaps", { p_email: who, p_meeting_key: k, p_limit: 100 });
      if (error || !Array.isArray(data)) return { ok: false, reason: error?.code === "42501" ? "forbidden" : "unavailable" };
      return { ok: true, recaps: data as RecapRow[] };
    },
    listMeetingPeople: async (k) => {
      const { data, error } = await rpc("l10_partner_meeting_people", { p_email: who, p_meeting_key: k });
      return !error && Array.isArray(data) ? (data as { id: string; name: string }[]) : [];
    },
    loadSalons: async () => notHere,
    loadTracker: async () => notHere,
    // Ask Sunny and Ask Bubbles have their own AI Training, which their own assistant reads.
    loadAiTraining: async () => notHere,
    loadAiTrainingLesson: async () => notHere,
    // The partner app reads the calendar with its own tool (docs/calendar-design.md §7), not through the Hub's assistant.
    loadCalendar: async () => notHere,
    loadMeetingSchedules: async () => {
      const { data, error } = await rpc("l10_partner_meeting_schedules", { p_email: who });
      return error ? { ok: false, reason: error.code === "42501" ? "forbidden" : "unavailable" } : { ok: true, meetings: meetingDetails(data, ...(await Promise.all([removalsOf(rpc, who), additionsOf(rpc, who)]))) };
    },
  };
}

export async function handlePartnerOp(
  raw: unknown,
  deps: { rpc: PartnerRpc; partnerId: string; assistantModel?: string; /** Storage for issue files, limited to one meeting (service.server.ts). */ files?: (meetingKey: string, uploadedBy: string | null) => FilesClient; /** Tests only: the byte-range reader. */ fetcher?: Parameters<typeof openFile>[2] },
): Promise<OpResult> {
  const parsed = REQUEST.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { error: "invalid" } };
  const req = parsed.data;
  // Every database call names the partner the Hub verified: the allowlist is per partner (l10.partner_meetings).
  const rpc: PartnerRpc = (fn, args) => deps.rpc(fn, { p_partner: deps.partnerId, ...args });
  const who = req.email;

  switch (req.op) {
    case "whoami": {
      const w = await whoami(rpc, who);
      return w ? { status: 200, body: { ...w } } : unavailable;
    }
    case "meeting": {
      // One call for the page: the person, the meeting (only if they may open it here), its document, people and roster.
      const w = await whoami(rpc, who);
      if (!w) return unavailable;
      const info = w.meetings.find((m) => m.key === req.key);
      if (!info || !w.userId || !isMeetingKey(req.key)) return notFound;
      const [loaded, people, removals, additions] = await Promise.all([
        rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: req.key }),
        rpc("l10_partner_meeting_people", { p_email: who, p_meeting_key: req.key }),
        removalsOf(rpc, who),
        additionsOf(rpc, who),
      ]);
      if (loaded.error) return fromDbError(loaded.error.code);
      return {
        status: 200,
        body: {
          info,
          viewer: { id: w.userId, name: w.name, isHubAdmin: w.isHubAdmin },
          loaded: loadedFrom(loaded.data),
          people: !people.error && Array.isArray(people.data) ? people.data : [],
          roster: rosterFor(req.key, removals[req.key], additions[req.key]),
          // The person's other meetings here (allowlisted and theirs), for "Send to meeting" on IDS.
          sendTargets: w.meetings.filter((m) => m.key !== req.key).map((m) => ({ key: m.key, name: m.name })),
        },
      };
    }
    case "load": {
      const { data, error } = await rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: req.key });
      return error ? fromDbError(error.code) : { status: 200, body: { ok: true, loaded: loadedFrom(data) } };
    }
    case "save": {
      const { data, error } = await rpc("l10_partner_save_meeting", { p_email: who, p_meeting_key: req.key, p_expected_version: req.expectedVersion, p_data: req.doc });
      if (!error) {
        const row = data as { version: number; updated_at: string };
        return { status: 200, body: { ok: true, version: row.version, updatedAt: row.updated_at } };
      }
      if (error.code === "L1001") {
        const latest = await rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: req.key });
        return latest.error ? unavailable : { status: 409, body: { ok: false, kind: "stale", latest: loadedFrom(latest.data) } };
      }
      return fromDbError(error.code);
    }
    case "end": {
      const r = req.recap;
      const { data, error } = await rpc("l10_partner_end_meeting", {
        p_email: who,
        p_meeting_key: req.key,
        p_session_id: r.sessionId,
        p_cascade: r.cascade,
        p_rating_avg: r.ratingAvg,
        p_duration_seconds: Math.round(r.durationSeconds),
        p_attendees: r.attendees,
        p_open_todos: r.openTodos,
        p_resolved_issues: r.resolvedIssues,
        ...(r.notes ? { p_notes: r.notes } : {}),
        ...(r.todosDone !== undefined && r.todosTotal !== undefined ? { p_todos_done: r.todosDone, p_todos_total: r.todosTotal } : {}),
      });
      return error ? fromDbError(error.code) : { status: 200, body: { ok: true, created: (data as { created?: boolean }).created === true } };
    }
    case "recaps": {
      const { data, error } = await rpc("l10_partner_list_recaps", { p_email: who, p_meeting_key: req.key, p_limit: req.limit ?? 100 });
      return error ? fromDbError(error.code) : { status: 200, body: { ok: true, recaps: Array.isArray(data) ? data : [] } };
    }
    case "history-list": {
      const { data, error } = await rpc("l10_partner_history_list", { p_email: who, p_meeting_key: req.key, p_limit: req.limit ?? 25, p_before_version: req.before ?? null });
      if (error) return fromDbError(error.code);
      type Row = { version: number; saved_at: string; saved_by_name: string | null; is_current: boolean; is_import: boolean; source: string | null; bytes: number };
      const rows = (Array.isArray(data) ? (data as Row[]) : []).map((r) => ({ version: r.version, savedAt: r.saved_at, savedByName: r.saved_by_name, isCurrent: r.is_current, isImport: r.is_import, source: r.source, bytes: r.bytes }));
      return { status: 200, body: { ok: true, rows } };
    }
    case "history-get": {
      const { data, error } = await rpc("l10_partner_history_get", { p_email: who, p_meeting_key: req.key, p_version: req.version });
      if (error) return fromDbError(error.code);
      return { status: 200, body: { ok: true, doc: data && typeof data === "object" && !Array.isArray(data) ? data : null } };
    }
    case "history-range": {
      if (req.to < req.from || req.to - req.from > 30) return { status: 400, body: { error: "invalid" } };
      const { data, error } = await rpc("l10_partner_history_range", { p_email: who, p_meeting_key: req.key, p_from_version: req.from, p_to_version: req.to });
      if (error) return fromDbError(error.code);
      const docs = (Array.isArray(data) ? (data as { version: number; data: Record<string, unknown> | null }[]) : []).map((r) => ({ version: r.version, doc: r.data ?? {} }));
      return { status: 200, body: { ok: true, docs } };
    }
    case "notifications-list": {
      const { data, error } = await rpc("l10_partner_notifications_list", { p_email: who, p_limit: req.limit ?? 100, p_unread_only: !!req.unreadOnly });
      const notifications = error ? null : parseNotifications(data);
      return notifications ? { status: 200, body: { ok: true, notifications } } : unavailable;
    }
    case "notifications-count": {
      const { data, error } = await rpc("l10_partner_notifications_unread_count", { p_email: who });
      return error || typeof data !== "number" ? unavailable : { status: 200, body: { ok: true, count: data } };
    }
    case "notifications-mark-read": {
      const { error } = await rpc("l10_partner_notifications_mark_read", { p_email: who, p_ids: req.ids });
      return error ? unavailable : { status: 200, body: { ok: true } };
    }
    case "notifications-mark-all-read": {
      const { error } = await rpc("l10_partner_notifications_mark_all_read", { p_email: who });
      return error ? unavailable : { status: 200, body: { ok: true } };
    }
    case "restore-version": {
      // The Hub's restoreVersionAction (src/app/meetings/history-actions.ts), step for step: hub admins only; the old
      // document is saved as a NEW version through the normal version-checked save; the live clock is kept.
      const w = await whoami(rpc, who);
      if (!w) return { status: 200, body: { ok: false, message: "The restore did not go through. Nothing was changed." } };
      if (!w.meetings.some((m) => m.key === req.key)) return notFound;
      if (!w.isHubAdmin) return { status: 200, body: { ok: false, message: "Only a Leadership Hub admin can restore a version." } };
      const [old, current] = await Promise.all([
        rpc("l10_partner_history_get", { p_email: who, p_meeting_key: req.key, p_version: req.version }),
        rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: req.key }),
      ]);
      if (old.error || current.error) return { status: 200, body: { ok: false, message: "The restore did not go through. Nothing was changed." } };
      const oldDoc = old.data && typeof old.data === "object" && !Array.isArray(old.data) ? (old.data as Record<string, unknown>) : null;
      if (!oldDoc) return { status: 200, body: { ok: false, message: "That version does not exist." } };
      const cur = loadedFrom(current.data);
      if (cur.version === req.version) return { status: 200, body: { ok: false, message: "That is already the current version." } };
      const doc: Record<string, unknown> = { ...oldDoc };
      if (cur.doc.timer !== undefined) doc.timer = cur.doc.timer;
      else delete doc.timer;
      const saved = await rpc("l10_partner_save_meeting", { p_email: who, p_meeting_key: req.key, p_expected_version: cur.version, p_data: doc });
      if (!saved.error) return { status: 200, body: { ok: true, version: (saved.data as { version: number }).version } };
      if (saved.error.code === "L1001") return { status: 200, body: { ok: false, message: "Someone saved the meeting just now. Reload the history and try again." } };
      if (saved.error.code === "42501") return { status: 200, body: { ok: false, message: "You do not have access to save this meeting." } };
      return { status: 200, body: { ok: false, message: "The restore did not go through. Nothing was changed." } };
    }
    case "calendar": {
      // The person's allowlisted meetings (role AND partner allowlist, in the database), one event per weekly
      // occurrence. An unknown email is an empty list, the same as a person with no meetings here.
      if (!validRange(req.from, req.to)) return { status: 400, body: { error: "invalid" } };
      const [meetings, reminders] = await Promise.all([
        rpc("l10_partner_calendar", { p_email: who, p_from: req.from, p_to: req.to }),
        rpc("calendar_partner_reminders", { p_email: who, p_from: req.from, p_to: req.to }),
      ]);
      if (meetings.error) return fromDbError(meetings.error.code);
      // The person's Hub reminders (their own and their team's); a reminder can be deleted only in the Hub.
      const own = reminders.error ? [] : reminderEvents(reminders.data).map((e) => ({ ...e, reminderId: undefined }));
      return { status: 200, body: { ok: true, events: [...meetingEvents(meetings.data), ...own], ...(reminders.error ? { partial: true } : {}) } };
    }
    case "meeting-schedules": {
      // The person's allowlisted L10s (role AND partner allowlist, in the database) with their day, Central time and
      // length, and the meeting page's attendees (names only). The Hub stays the one place a schedule is set.
      const { data, error } = await rpc("l10_partner_meeting_schedules", { p_email: who });
      if (error) return fromDbError(error.code);
      return { status: 200, body: { ok: true, meetings: meetingDetails(data, ...(await Promise.all([removalsOf(rpc, who), additionsOf(rpc, who)]))) } };
    }
    case "set-meeting-schedule": {
      // The meeting's attendees and hub admins (20261217120000), on a meeting on this partner's calendar list; checked in
      // the database, which also tells the other attendees. Stored here, so the Hub and both apps follow it. ok:false
      // says why, so the app can show it.
      const { error } = await rpc("l10_partner_set_meeting_schedule", {
        p_email: who,
        p_meeting_key: req.key,
        p_weekday: req.weekday,
        p_time: req.time,
        p_minutes: req.minutes,
        // Every 2 weeks (20261226120000): only when the app sends it; left out, the database keeps what is stored.
        ...(req.everyWeeks !== undefined ? { p_every_weeks: req.everyWeeks, p_first_date: req.firstDate ?? null } : {}),
      });
      if (!error) return { status: 200, body: { ok: true } };
      if (error.code === "42501") return { status: 200, body: { ok: false, reason: "forbidden" } };
      if (error.code === "22023" || error.code === "22P02") return { status: 200, body: { ok: false, reason: "invalid" } };
      return { status: 200, body: { ok: false, reason: "unavailable" } };
    }
    case "set-meeting-occurrence": {
      // "Only this date" (20261217120000): the meeting's attendees and hub admins; the database tells the other attendees.
      const { error } = await rpc("l10_partner_set_meeting_occurrence", {
        p_email: who,
        p_meeting_key: req.key,
        p_date: req.date,
        p_time: req.time,
        p_minutes: req.minutes,
        p_cancelled: req.cancelled,
      });
      if (!error) return { status: 200, body: { ok: true } };
      if (error.code === "42501") return { status: 200, body: { ok: false, reason: "forbidden" } };
      if (error.code === "22023" || error.code === "22P02") return { status: 200, body: { ok: false, reason: "invalid" } };
      return { status: 200, body: { ok: false, reason: "unavailable" } };
    }
    case "delete-recap":
    case "restore-recap": {
      // The Hub's l10_delete_recap / l10_restore_recap (hub admins only), for a recap of an allowlisted meeting.
      const fn = req.op === "delete-recap" ? "l10_partner_delete_recap" : "l10_partner_restore_recap";
      const { data, error } = await rpc(fn, { p_email: who, p_id: req.id });
      if (!error) return { status: 200, body: { ok: true, already: (data as { already?: boolean } | null)?.already === true } };
      if (error.code === "42501") return { status: 200, body: { ok: false, kind: "forbidden", message: "Only hub admins can delete recaps." } };
      if (error.code === "22023" || error.code === "22P02") return { status: 200, body: { ok: false, kind: "invalid", message: "That recap no longer exists." } };
      return { status: 200, body: { ok: false, kind: "unavailable", message: "The recap was not deleted. Nothing changed: try again." } };
    }
    case "file-prepare":
    case "file-finish":
    case "file-open": {
      // The database first: this partner + email may open this meeting (allowlist, account, role). Then the Hub's own
      // file code, with Storage limited to this meeting's folder in l10-files.
      const w = await whoami(rpc, who);
      if (!w) return { status: 200, body: { ok: false, error: { kind: "unavailable", message: "The file could not be handled just now. Try again in a moment." } } };
      if (!w.meetings.some((m) => m.key === req.key) || !deps.files) return notFound;
      const ctx = { client: deps.files(req.key, w.name), fixture: false };
      const reply =
        req.op === "file-prepare"
          ? await prepareUpload(ctx, { key: req.key, issueId: req.issueId, name: req.name, size: req.size })
          : req.op === "file-finish"
            ? await finishUpload(ctx, { key: req.key, issueId: req.issueId, path: req.path, name: req.name }, deps.fetcher)
            : await openFile(ctx, { key: req.key, path: req.path, name: req.name }, deps.fetcher);
      return { status: 200, body: reply as unknown as Record<string, unknown> };
    }
    case "send-issue": {
      // The Hub's sendIssueAction (src/app/meetings/actions.ts): both meetings must be on this partner's allowlist and
      // the person's (whoami); the copy is saved through the same version-checked, role-checked partner save.
      const w = await whoami(rpc, who);
      if (!w) return { status: 200, body: { ok: false, message: "The issue could not be sent just now. Nothing was changed: try again." } };
      const from = w.meetings.find((m) => m.key === req.key);
      const to = w.meetings.find((m) => m.key === req.to);
      if (!from || !to) return notFound;
      const outcome = await sendIssue(
        {
          load: async (k) => {
            const { data, error } = await rpc("l10_partner_load_meeting", { p_email: who, p_meeting_key: k });
            return error ? { ok: false } : { ok: true, loaded: loadedFrom(data) };
          },
          save: async (k, version, doc) => {
            const { error } = await rpc("l10_partner_save_meeting", { p_email: who, p_meeting_key: k, p_expected_version: version, p_data: doc });
            if (!error) return { ok: true };
            if (error.code === "L1001") return { ok: false, stale: true };
            if (error.code === "42501") return { ok: false, stale: false, message: `You do not have access to save ${to.name}.` };
            return { ok: false, stale: false };
          },
        },
        { from: { key: from.key, name: from.name }, to: { key: to.key, name: to.name }, issueId: req.issueId, by: (w.name ?? "").split(/\s+/)[0] || "Someone" },
      );
      return { status: 200, body: outcome as unknown as Record<string, unknown> };
    }
    case "send-note": {
      // The Hub's send_note, as this person's Hub account, only for an allowlisted meeting they attend (42501 -> 404).
      const { data, error } = await rpc("l10_partner_send_note", { p_email: who, p_meeting_key: req.key, p_recipients: req.recipientIds, p_text: req.text, p_ref: req.ref });
      if (error) {
        if (error.code === "42501") return notFound;
        if (error.code === "54000") return { status: 200, body: { ok: false, reason: "limit" } };
        if (error.code === "22023") return { status: 200, body: { ok: false, reason: "invalid" } };
        return { status: 200, body: { ok: false, reason: "unavailable" } };
      }
      if (!Array.isArray(data)) return { status: 200, body: { ok: false, reason: "unavailable" } };
      const STATUSES = ["sent", "already_sent", "not_in_meeting", "muted", "self"];
      const results = data.flatMap((r: unknown) => {
        const o = r as { recipient?: unknown; name?: unknown; status?: unknown };
        return typeof o.recipient === "string" && typeof o.status === "string" && STATUSES.includes(o.status)
          ? [{ id: o.recipient, name: typeof o.name === "string" ? o.name : "Someone", status: o.status }]
          : [];
      });
      return { status: 200, body: { ok: true, results } };
    }
    case "assistant-config": {
      const w = await whoami(rpc, who);
      if (!w) return unavailable;
      const meeting = w.meetings.find((m) => m.key === req.key);
      if (!meeting) return notFound;
      const tools = makeAppTools(partnerLoaders(rpc, who));
      const schema = (t: { inputSchema: unknown }) => z.toJSONSchema(t.inputSchema as z.ZodType);
      const date = centralToday();
      return {
        status: 200,
        body: {
          // The Hub's own system prompt and model settings, plus what is (and is not) available from the partner app.
          system: buildSystemPrompt({ pathname: req.pathname, date, minutes: centralMinutes() }) + PARTNER_PROMPT(meeting, PARTNER_NAMES[deps.partnerId] ?? "a partner app"),
          model: resolveModel(false, deps.assistantModel),
          deepModel: MODELS.deep,
          maxSteps: MAX_STEPS,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          // Everything else the Hub's route sets per answer, so the partner app runs the same assistant (owner's decision,
          // 13 Nov 2026): thinking and effort (Deep think), Anthropic's web search / fetch, and the attachment limits.
          thinking: THINKING,
          effort: { fast: effortFor(false), deep: effortFor(true) },
          webTools: WEB_TOOLS,
          attachments: { maxFiles: MAX_FILES_PER_MESSAGE, maxBytes: MAX_FILE_BYTES },
          tools: {
            getMeeting: { description: tools.getMeeting.description, inputSchema: schema(tools.getMeeting) },
            getMeetingRecaps: { description: tools.getMeetingRecaps.description, inputSchema: schema(tools.getMeetingRecaps) },
            draftNote: { description: tools.draftNote.description, inputSchema: schema(tools.draftNote) },
          },
        },
      };
    }
    case "assistant-tool": {
      const w = await whoami(rpc, who);
      if (!w) return unavailable;
      if (!w.meetings.some((m) => m.key === req.key)) return notFound;
      const tools = makeAppTools(partnerLoaders(rpc, who));
      const t = tools[req.tool];
      const input = (t.inputSchema as z.ZodType).safeParse(req.input);
      if (!input.success) return { status: 400, body: { error: "invalid" } };
      const execute = t.execute as (input: unknown, options: unknown) => Promise<unknown>;
      const result = await execute(input.data, { toolCallId: "partner", messages: [] });
      return { status: 200, body: { ok: true, result: result as Record<string, unknown> } };
    }
  }
}
