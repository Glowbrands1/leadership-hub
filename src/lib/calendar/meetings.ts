import { z } from "zod";
import type { CalendarEvent } from "./types";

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
});

/** Rows from the database; malformed rows are dropped, never shown half-read. */
export function meetingEvents(rows: unknown): CalendarEvent[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    const r = ROW.safeParse(raw);
    if (!r.success) return [];
    const { key, name, date, start_time, minutes } = r.data;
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
      },
    ];
  });
}
