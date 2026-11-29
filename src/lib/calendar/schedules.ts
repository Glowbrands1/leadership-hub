import { z } from "zod";
import { FULL_NAMES, MEETING_LEADER, MEMBERS, isMeetingKey, orderMeetings } from "../meetings/config";

/**
 * Each L10's schedule and attendees, for the Calendar's meeting panel, its "No day set" list and the assistants
 * (docs/calendar-design.md §5d). The schedule is the database's (public.l10_my_meeting_schedules /
 * l10_partner_meeting_schedules, 20261215120000), read as the person, so it lists only meetings they may open. The
 * attendees are the Hub's display list for that meeting (MEMBERS, as the meeting page shows them), names only. Pure.
 */
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const ROW = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  name: z.string().min(1).max(300),
  team: z.string().max(300).nullable().optional(),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  start_time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  minutes: z.number().int().min(1).max(1440).nullable().optional(),
  opens_in_app: z.boolean().optional(),
});

export interface MeetingDetails {
  key: string;
  name: string;
  team: string | null;
  /** 0 = Sunday … 6 = Saturday; null = no day set. */
  weekday: number | null;
  /** Central "HH:MM"; null = time not set. */
  startTime: string | null;
  minutes: number | null;
  /** Who leads it live, and who attends, as the meeting page lists them. Names only. */
  leader: string | null;
  attendees: string[];
  /** The meeting's page in the Hub. */
  href: string;
  /** Partner readers only: false when the partner app shows this meeting but opens it in the Hub (20261216120000). */
  opensInApp?: boolean;
}

const fullName = (first: string) => FULL_NAMES[first] ?? first;

/** The Hub's display list for a meeting: the leader first, then everyone else in the page's order. */
export function attendeesOf(key: string): { leader: string | null; attendees: string[] } {
  if (!isMeetingKey(key)) return { leader: null, attendees: [] };
  const leader = MEETING_LEADER[key] ? fullName(MEETING_LEADER[key]) : null;
  const rest = MEMBERS[key].map(fullName).filter((n) => n !== leader);
  return { leader, attendees: leader ? [leader, ...rest] : rest };
}

/** Rows from the database, in the meetings page's order; malformed rows are dropped, never shown half-read. */
export function meetingDetails(rows: unknown): MeetingDetails[] {
  if (!Array.isArray(rows)) return [];
  const parsed = rows.flatMap((raw) => {
    const r = ROW.safeParse(raw);
    if (!r.success) return [];
    const { key, name, team, weekday, start_time, minutes, opens_in_app } = r.data;
    return [
      {
        key,
        name,
        team: team ?? null,
        weekday: weekday ?? null,
        startTime: start_time ?? null,
        minutes: minutes ?? null,
        ...attendeesOf(key),
        href: `/meetings/${key}`,
        ...(opens_in_app === false ? { opensInApp: false } : {}),
      },
    ];
  });
  return orderMeetings(parsed);
}

/** The meetings that never appear on the calendar because no day is set. */
export function noDaySet(details: readonly MeetingDetails[]): MeetingDetails[] {
  return details.filter((d) => d.weekday === null);
}

/** "Mondays at 9:00 AM CT · 90 min", "Tuesdays · time not set · 60 min", "No day set". */
export function scheduleLabel(d: Pick<MeetingDetails, "weekday" | "startTime" | "minutes">): string {
  if (d.weekday === null) return "No day set";
  const day = `${WEEKDAY_NAMES[d.weekday]}s`;
  const time = d.startTime ? `at ${clock(d.startTime)} CT` : "time not set";
  return [d.startTime ? `${day} ${time}` : `${day} · ${time}`, d.minutes ? `${d.minutes} min` : null].filter(Boolean).join(" · ");
}

function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** What a hub admin may save: a day (or none), a Central time (or none) and a length. */
export const SCHEDULE_INPUT = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  weekday: z.number().int().min(0).max(6).nullable(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  minutes: z.number().int().min(5).max(480).nullable(),
});
export type ScheduleInput = z.infer<typeof SCHEDULE_INPUT>;

/**
 * "Only this date" (the owner, 27 Nov 2026: "make it recurring or just for that specific time"): one occurrence's Central
 * time and length, or cancelled; no time, no length and not cancelled puts the date back on the weekly schedule.
 */
export const OCCURRENCE_INPUT = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  minutes: z.number().int().min(5).max(480).nullable(),
  cancelled: z.boolean(),
});
export type OccurrenceInput = z.infer<typeof OCCURRENCE_INPUT>;
export type ScheduleSaveResult = { ok: true } | { ok: false; reason: "forbidden" | "invalid" | "unavailable" };

/** Fixture mode only: the schedules the migration would give these meetings (the Leadership L10 at 9:00). */
export function fixtureScheduleRows(meetings: { key: string; name: string; team?: string; cadence: string }[]) {
  const days = WEEKDAY_NAMES.map((n) => n.toLowerCase());
  return meetings.map((m) => {
    const day = days.findIndex((n) => m.cadence.toLowerCase().startsWith(n));
    return {
      key: m.key,
      name: m.name,
      team: m.team ?? null,
      weekday: day < 0 ? null : day,
      start_time: m.key === "leadership" ? "09:00" : null,
      minutes: Number(m.cadence.match(/(\d+)\s*min/)?.[1]) || null,
    };
  });
}
