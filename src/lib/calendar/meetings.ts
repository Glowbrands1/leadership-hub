import { z } from "zod";
import { isLimitedHubUser } from "@/lib/hub-auth";
import type { CalendarEvent } from "./types";

/** How many L10s a calendar may show. "all" is admins and leadership (names of meetings they do not attend stay). */
export type MeetingVisibility = "all" | "maintenance" | "none";

export function meetingVisibility(roles: readonly string[] | null | "error"): MeetingVisibility {
  // A failed lookup shows no L10 names rather than every meeting.
  if (roles === "error" || roles === null) return "none";
  if (!isLimitedHubUser(roles)) return "all";
  return roles.includes("meeting_maintenance") ? "maintenance" : "none";
}

/**
 * Salon-only people see no L10s. Maintenance salon viewers see the Maintenance L10 only.
 * A row with attending false is a meeting they do not attend (name, day and time only). Holidays and reminders stay.
 */
export function scopeMeetingEvents(events: CalendarEvent[], visibility: MeetingVisibility): CalendarEvent[] {
  if (visibility === "all") return events;
  if (visibility === "none") return events.filter((e) => e.kind !== "meeting");
  return events.filter((e) => e.kind !== "meeting" || (e.meetingKey === "maintenance" && e.attending !== false));
}

/**
 * Upcoming L10 meetings as calendar events: the rows public.l10_my_calendar / l10_partner_calendar return
 * (20261212120000_l10_meeting_schedule.sql) mapped to the shared event shape. Pure.
 */
const ROW = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  name: z.string().min(1).max(300),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  minutes: z.number().int().min(1).max(1440).nullable().optional(),
  /** Partner readers only (20261216120000): whether the partner app may open this meeting itself. */
  opens_in_app: z.boolean().optional(),
  /** This date's time was changed for this date only (20261217120000). */
  one_off: z.boolean().optional(),
  /** false: the person does not attend it; the row has its name, day and time only (20261218120000). */
  attending: z.boolean().optional(),
});

/** Rows from the database; malformed rows are dropped, never shown half-read. */
export function meetingEvents(rows: unknown): CalendarEvent[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    const r = ROW.safeParse(raw);
    if (!r.success) return [];
    const { key, name, date, start_time, minutes, opens_in_app, one_off, attending } = r.data;
    return [
      {
        id: `hub:meeting:${key}:${date}`,
        source: "leadership-hub" as const,
        kind: "meeting" as const,
        title: name,
        date,
        ...(start_time ? { startTime: start_time } : {}),
        ...(minutes ? { minutes } : {}),
        status: "upcoming" as const,
        href: `/meetings/${key}`,
        meetingKey: key,
        ...(opens_in_app === false ? { opensInApp: false } : {}),
        ...(one_off ? { oneOff: true } : {}),
        ...(attending === false ? { attending: false } : {}),
      },
    ];
  });
}

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * Fixture mode only (synthetic previews and tests): the rows l10_my_calendar would return for these meetings, from each
 * cadence's weekday and minutes, with the Leadership L10 at 9:00 as in the migration.
 */
export function fixtureMeetingRows(meetings: { key: string; name: string; cadence: string }[], from: string, to: string) {
  const rows: { key: string; name: string; date: string; start_time: string | null; minutes: number | null }[] = [];
  for (let d = from; d <= to; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    for (const m of meetings) {
      const day = DAY_NAMES.findIndex((n) => m.cadence.toLowerCase().startsWith(n));
      if (day !== dow) continue;
      const minutes = Number(m.cadence.match(/(\d+)\s*min/)?.[1]) || null;
      rows.push({ key: m.key, name: m.name, date: d, start_time: m.key === "leadership" ? "09:00" : null, minutes });
    }
  }
  return rows;
}
