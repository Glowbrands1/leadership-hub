import { z } from "zod";
import { listedNames, type Additions, type Removals } from "../meetings/removals";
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
  /** 1 = every week, 2 = every other week (20261226120000). Older databases leave it out: every week. */
  every_weeks: z.union([z.literal(1), z.literal(2)]).optional(),
  first_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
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
  /**
   * 1 = every week, 2 = every other week (a district manager, 1 Dec 2026: "change the time and date of my meetings to
   * Bi-weekly"; 20261226120000). Always sent: the Ask apps offer "Every 2 weeks" only when it is there.
   */
  everyWeeks?: 1 | 2;
  /** With every 2 weeks: one date it is held on (YYYY-MM-DD); the weeks alternate from there. */
  firstDate?: string | null;
}

const fullName = (first: string) => FULL_NAMES[first] ?? first;

/** The Hub's display list for a meeting: the leader first, then everyone else in the page's order. */
export function attendeesOf(key: string, removed: readonly string[] = [], added: readonly string[] = []): { leader: string | null; attendees: string[] } {
  if (!isMeetingKey(key)) return { leader: null, attendees: [] };
  const leads = MEETING_LEADER[key] ? fullName(MEETING_LEADER[key]) : null;
  const leader = leads && !removed.includes(leads) ? leads : null;
  const rest = listedNames(MEMBERS[key].map(fullName), added, removed).filter((n) => n !== leader);
  return { leader, attendees: leader ? [leader, ...rest] : rest };
}

/** Rows from the database, in the meetings page's order; malformed rows are dropped, never shown half-read. */
export function meetingDetails(rows: unknown, removals: Removals = {}, additions: Additions = {}): MeetingDetails[] {
  if (!Array.isArray(rows)) return [];
  const parsed = rows.flatMap((raw) => {
    const r = ROW.safeParse(raw);
    if (!r.success) return [];
    const { key, name, team, weekday, start_time, minutes, opens_in_app, every_weeks, first_date } = r.data;
    const everyWeeks = every_weeks === 2 && weekday != null && first_date ? 2 : 1;
    return [
      {
        key,
        name,
        team: team ?? null,
        weekday: weekday ?? null,
        startTime: start_time ?? null,
        minutes: minutes ?? null,
        ...attendeesOf(key, removals[key], additions[key]),
        href: `/meetings/${key}`,
        ...(opens_in_app === false ? { opensInApp: false } : {}),
        everyWeeks,
        firstDate: everyWeeks === 2 ? (first_date ?? null) : null,
      } satisfies MeetingDetails,
    ];
  });
  return orderMeetings(parsed);
}

/** The meetings that never appear on the calendar because no day is set. */
export function noDaySet(details: readonly MeetingDetails[]): MeetingDetails[] {
  return details.filter((d) => d.weekday === null);
}

/** Whether a date is one of the meeting's regular dates (its weekday, and its week when every 2 weeks): l10._on_schedule. */
export function onSchedule(d: Pick<MeetingDetails, "weekday"> & Partial<Pick<MeetingDetails, "everyWeeks" | "firstDate">>, iso: string): boolean {
  if (d.weekday === null || new Date(`${iso}T12:00:00Z`).getUTCDay() !== d.weekday) return false;
  if (d.everyWeeks !== 2 || !d.firstDate) return true;
  const days = Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${d.firstDate}T12:00:00Z`)) / 86_400_000);
  return (((days / 7) % 2) + 2) % 2 === 0;
}

/** "Mondays at 9:00 AM CT · 90 min", "Every other Tuesday at 10:00 AM CT · 60 min", "Tuesdays · time not set · 60 min", "No day set". */
export function scheduleLabel(d: Pick<MeetingDetails, "weekday" | "startTime" | "minutes"> & Partial<Pick<MeetingDetails, "everyWeeks">>): string {
  if (d.weekday === null) return "No day set";
  const day = d.everyWeeks === 2 ? `Every other ${WEEKDAY_NAMES[d.weekday]}` : `${WEEKDAY_NAMES[d.weekday]}s`;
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
  /** Left out: what is stored is kept (an Ask app that does not know about every 2 weeks). */
  everyWeeks: z.union([z.literal(1), z.literal(2)]).optional(),
  /** With everyWeeks 2: a date it is held on, on the chosen weekday. */
  firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).refine((v) => v.everyWeeks !== 2 || (v.weekday !== null && !!v.firstDate && new Date(`${v.firstDate}T12:00:00Z`).getUTCDay() === v.weekday), {
  message: "Every 2 weeks needs a day and a first date on that day",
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
