import "server-only";

import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { fixtureMode, listMyMeetings } from "@/lib/meetings/data.server";
import { fixtureMeetingRows, meetingEvents } from "./meetings";
import { mergeSources } from "./merge";
import { fetchRemoteEvents, remoteConfigs } from "./remote";
import { validRange } from "./range";
import type { CalendarView, SourceResult } from "./types";

/**
 * The signed-in person's calendar in the Hub (docs/calendar-design.md): their L10s from the Hub's own database
 * (public.l10_my_calendar, as that person, so the database decides), plus Ask Sunny's and Ask Bubbles' events for the
 * same email through their signed partner endpoints. Each source is read on every call (with the 60-second cache in
 * remote.ts); one that fails adds a note and the rest still show.
 */
export type CalendarOutcome = { ok: true; view: CalendarView } | { ok: false; reason: "not-configured" | "unavailable" | "invalid" };

export async function loadMyCalendar(from: string, to: string): Promise<CalendarOutcome> {
  if (!validRange(from, to)) return { ok: false, reason: "invalid" };
  if (fixtureMode()) {
    const mine = await listMyMeetings();
    const rows = mine.ok ? fixtureMeetingRows(mine.meetings, from, to) : [];
    return { ok: true, view: mergeSources(from, to, [{ source: "leadership-hub", state: "ok", events: meetingEvents(rows) }]) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "unavailable" };

  const own: Promise<SourceResult> = Promise.resolve(supabase.rpc("l10_my_calendar", { p_from: from, p_to: to })).then(
    ({ data, error }): SourceResult => (error ? { source: "leadership-hub", state: "failed" } : { source: "leadership-hub", state: "ok", events: meetingEvents(data) }),
    (): SourceResult => ({ source: "leadership-hub", state: "failed" }),
  );
  const { configs } = remoteConfigs(process.env);
  const remote = user.email ? configs.map((c) => fetchRemoteEvents(c, { email: user.email! }, { from, to }, { fetcher: (url, init) => fetch(url, { ...init, cache: "no-store" }) })) : [];
  const results = await Promise.all([own, ...remote]);
  return { ok: true, view: mergeSources(from, to, results) };
}
