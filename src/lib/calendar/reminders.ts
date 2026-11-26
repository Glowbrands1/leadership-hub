import { z } from "zod";
import type { CalendarEvent } from "./types";

/**
 * Personal reminders ("+ New event") as calendar events: the rows public.calendar_my_reminders /
 * calendar_partner_reminders return (20261213120000_calendar_reminders.sql). Pure.
 */
export const REMINDER_TITLE_MAX = 200;
export const VISIBILITIES = ["only_me", "my_team"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_LABEL: Record<Visibility, string> = { only_me: "Only me", my_team: "My team" };

const ROW = z.object({
  id: z.string().regex(/^[0-9a-f-]{36}$/i),
  title: z.string().min(1).max(REMINDER_TITLE_MAX),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  visibility: z.enum(VISIBILITIES),
  mine: z.boolean(),
  owner_name: z.string().max(120).nullable().optional(),
});

export function reminderEvents(rows: unknown, href = "/meetings/calendar"): CalendarEvent[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    const r = ROW.safeParse(raw);
    if (!r.success) return [];
    const { id, title, date, start_time, visibility, mine, owner_name } = r.data;
    return [
      {
        id: `hub:reminder:${id}`,
        source: "leadership-hub" as const,
        kind: "reminder" as const,
        title,
        date,
        ...(start_time ? { startTime: start_time } : {}),
        href,
        visibility,
        mine,
        ...(!mine && owner_name ? { by: owner_name } : {}),
        reminderId: id,
      },
    ];
  });
}

/** What the "+ New event" form and the chat's reminder card send. */
export const REMINDER_INPUT = z.object({
  title: z.string().trim().min(1).max(REMINDER_TITLE_MAX),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  visibility: z.enum(VISIBILITIES),
  ref: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
});
export type ReminderInput = z.infer<typeof REMINDER_INPUT>;

export type ReminderSaveResult = { ok: true; id: string; already: boolean } | { ok: false; reason: "invalid" | "limit" | "signin" | "unavailable" };

/** The chat's draft: what the assistant proposes; nothing is saved until the person presses Save on the card. */
export interface ReminderDraft {
  status: "draft_not_saved";
  title: string;
  date: string;
  time: string | null;
  visibility: Visibility;
}
export function isReminderDraft(v: unknown): v is ReminderDraft {
  const d = v as ReminderDraft | null;
  return !!d && d.status === "draft_not_saved" && typeof d.title === "string" && typeof d.date === "string" && (d.visibility === "only_me" || d.visibility === "my_team");
}
/** The card's id for calendar_reminder_save: the tool call id, kept to [A-Za-z0-9_-], at most 60 characters. */
export const reminderRef = (toolCallId: string) => (`r-${toolCallId}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || "r-card");
