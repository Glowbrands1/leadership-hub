import "server-only";
import { after } from "next/server";
import { holidayId, holidaysBetween, holidayTitle } from "./holidays";

import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { fixtureMode, listMyMeetings, loadAdditions, loadRemovals } from "@/lib/meetings/data.server";
import { fixtureMeetingRows, meetingEvents, meetingVisibility, scopeMeetingEvents } from "./meetings";
import { REMINDER_INPUT, reminderEvents, type ReminderInput, type ReminderSaveResult } from "./reminders";
import { mergeSources } from "./merge";
import { fetchRemoteEvents, remoteConfigs } from "./remote";
import { notifyOps } from "@/lib/ops/alerts";
import { validRange } from "./range";
import type { CalendarView, SourceResult } from "./types";
import { OCCURRENCE_INPUT, SCHEDULE_INPUT, fixtureScheduleRows, meetingDetails, type MeetingDetails, type OccurrenceInput, type ScheduleInput, type ScheduleSaveResult } from "./schedules";

/**
 * The signed-in person's calendar in the Hub (docs/calendar-design.md): their L10s from the Hub's own database
 * (public.l10_my_calendar, as that person, so the database decides), plus Ask Sunny's and Ask Bubbles' events for the
 * same email through their signed partner endpoints. Each source is read on every call (with the 60-second cache in
 * remote.ts); one that fails adds a note and the rest still show.
 */
export type CalendarOutcome = { ok: true; view: CalendarView } | { ok: false; reason: "not-configured" | "unavailable" | "invalid" };

/** US holidays for the range (the owner, 27 Nov 2026: "can you also add holidays in the calendar in all apps pls US holiday"). */
function holidaySource(from: string, to: string): SourceResult {
  return {
    source: "leadership-hub",
    state: "ok",
    events: holidaysBetween(from, to).map((h) => ({ id: holidayId("hub", h), source: "leadership-hub", kind: "holiday", title: holidayTitle(h), date: h.date, href: "/meetings/calendar" })),
  };
}

export async function loadMyCalendar(from: string, to: string): Promise<CalendarOutcome> {
  if (!validRange(from, to)) return { ok: false, reason: "invalid" };
  if (fixtureMode()) {
    const mine = await listMyMeetings();
    const rows = mine.ok ? fixtureMeetingRows(mine.meetings, from, to) : [];
    return { ok: true, view: mergeSources(from, to, [{ source: "leadership-hub", state: "ok", events: meetingEvents(rows) }, holidaySource(from, to)]) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "unavailable" };

  const rolesRead = Promise.resolve(supabase.rpc("hub_my_roles"));
  const own: Promise<SourceResult> = Promise.resolve(supabase.rpc("l10_my_calendar", { p_from: from, p_to: to })).then(
    ({ data, error }): SourceResult => (error ? { source: "leadership-hub", state: "failed" } : { source: "leadership-hub", state: "ok", events: meetingEvents(data) }),
    (): SourceResult => ({ source: "leadership-hub", state: "failed" }),
  );
  const reminders: Promise<SourceResult> = Promise.resolve(supabase.rpc("calendar_my_reminders", { p_from: from, p_to: to })).then(
    ({ data, error }): SourceResult => (error ? { source: "leadership-hub", state: "failed" } : { source: "leadership-hub", state: "ok", events: reminderEvents(data) }),
    (): SourceResult => ({ source: "leadership-hub", state: "failed" }),
  );
  const { configs, off } = remoteConfigs(process.env);
  const remote = user.email ? configs.map((c) => fetchRemoteEvents(c, { email: user.email! }, { from, to }, { fetcher: (url, init) => fetch(url, { ...init, cache: "no-store" }) })) : [];
  const results = [...(await Promise.all([own, reminders, ...remote])), holidaySource(from, to)];
  /*
   * Owner, 29 Nov 2026: "make sure we see problem first before manager see it". A source that failed, or an Ask app
   * the Hub is not set up to read, tells the developer (Ask Sunny's bell), after the page is sent. Source names only.
   */
  const failedSources = [...new Set(results.filter((r) => r.state === "failed").map((r) => r.source))].sort();
  if (failedSources.length > 0 || off.length > 0) {
    after(async () => {
      if (failedSources.length > 0) {
        await notifyOps({ kind: "hub_calendar_source_failed", title: "the calendar could not read a source", detail: `The Hub calendar could not read: ${failedSources.join(", ")}. People see a note and those events are missing.` });
      }
      if (off.length > 0) {
        await notifyOps({ kind: "hub_calendar_source_off", title: "the calendar is not set up for an app", detail: `The Hub calendar is not set up to read: ${[...off].sort().join(", ")} (URL or HUB_PARTNER_SECRET missing). Those events never show.` });
      }
    });
  }
  const { data: roleData, error: roleError } = await rolesRead;
  const visibility = meetingVisibility(!roleError && Array.isArray(roleData) ? (roleData as string[]) : "error");
  const view = mergeSources(from, to, results);
  // The database hides other L10s once its migration is applied. This also hides them before that, from the attending flag the calendar already returns.
  return { ok: true, view: visibility === "all" ? view : { ...view, events: scopeMeetingEvents(view.events, visibility) } };
}

/** "+ New event" and the chat's reminder card: saved as the signed-in person (public.calendar_reminder_save). */
export async function saveReminder(input: ReminderInput): Promise<ReminderSaveResult> {
  const parsed = REMINDER_INPUT.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (fixtureMode()) return { ok: true, id: "00000000-0000-0000-0000-000000000000", already: false };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "signin" };
  const supabase = await createRequestClient(config);
  const r = parsed.data;
  const { data, error } = await supabase.rpc("calendar_reminder_save", { p_title: r.title, p_date: r.date, p_time: r.time, p_visibility: r.visibility, p_ref: r.ref });
  if (error) return { ok: false, reason: error.code === "54000" ? "limit" : error.code === "22023" ? "invalid" : error.code === "42501" ? "signin" : "unavailable" };
  const row = data as { id: string; already: boolean };
  return { ok: true, id: row.id, already: row.already === true };
}

/** Delete one of the person's own reminders (the database refuses anyone else's). */
export async function deleteReminder(id: string): Promise<{ ok: boolean }> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || fixtureMode()) return { ok: fixtureMode() };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("calendar_reminder_delete", { p_id: id });
  return { ok: !error && data === true };
}

/**
 * Every L10 the signed-in person may open, with its day, Central time, length and attendees (public.l10_my_meeting_schedules,
 * as that person), and whether they may change a time. Every meeting listed is one they attend or, as a hub admin, may
 * open, and those are exactly the people who may change its time (20261217120000; the database checks it on save).
 */
export type SchedulesOutcome = { ok: true; meetings: MeetingDetails[]; canEdit: boolean } | { ok: false; reason: "not-configured" | "unavailable" };

export async function loadMySchedules(): Promise<SchedulesOutcome> {
  if (fixtureMode()) {
    const mine = await listMyMeetings();
    return { ok: true, meetings: meetingDetails(mine.ok ? fixtureScheduleRows(mine.meetings) : []), canEdit: false };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const [{ data, error }, removals, additions] = await Promise.all([supabase.rpc("l10_my_meeting_schedules"), loadRemovals(), loadAdditions()]);
  if (error) return { ok: false, reason: "unavailable" };
  return { ok: true, meetings: meetingDetails(data, removals ?? {}, additions), canEdit: true };
}

/** A meeting's attendee or a hub admin sets its weekly day, Central time and length (public.l10_set_meeting_schedule refuses anyone else). */
export async function saveSchedule(input: ScheduleInput): Promise<ScheduleSaveResult> {
  const parsed = SCHEDULE_INPUT.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (fixtureMode()) return { ok: false, reason: "unavailable" };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "unavailable" };
  const supabase = await createRequestClient(config);
  const r = parsed.data;
  const { error } = await supabase.rpc("l10_set_meeting_schedule", {
    p_meeting_key: r.key,
    p_weekday: r.weekday,
    p_time: r.time,
    p_minutes: r.minutes,
    ...(r.everyWeeks !== undefined ? { p_every_weeks: r.everyWeeks, p_first_date: r.firstDate ?? null } : {}),
  });
  if (error) return { ok: false, reason: error.code === "42501" ? "forbidden" : error.code === "22023" ? "invalid" : "unavailable" };
  return { ok: true };
}

/** "Only this date": one occurrence's time and length, or cancelled (public.l10_set_meeting_occurrence; attendees and admins). */
export async function saveOccurrence(input: OccurrenceInput): Promise<ScheduleSaveResult> {
  const parsed = OCCURRENCE_INPUT.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (fixtureMode()) return { ok: false, reason: "unavailable" };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "unavailable" };
  const supabase = await createRequestClient(config);
  const { key, date, time, minutes, cancelled } = parsed.data;
  const { error } = await supabase.rpc("l10_set_meeting_occurrence", { p_meeting_key: key, p_date: date, p_time: time, p_minutes: minutes, p_cancelled: cancelled });
  if (!error) return { ok: true };
  if (error.code === "42501") return { ok: false, reason: "forbidden" };
  if (error.code === "22023" || error.code === "22P02") return { ok: false, reason: "invalid" };
  return { ok: false, reason: "unavailable" };
}
