"use server";

import { revalidatePath } from "next/cache";
import { deleteReminder, loadMyCalendar, loadMySchedules, saveOccurrence, saveReminder, saveSchedule } from "@/lib/calendar/data.server";
import { isMonth, monthGrid, monthOf } from "@/lib/calendar/range";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import type { CalendarView } from "@/lib/calendar/types";
import { centralToday } from "@/lib/next-l10";
import type { OccurrenceInput, ScheduleInput, ScheduleSaveResult } from "@/lib/calendar/schedules";
import type { ReminderInput, ReminderSaveResult } from "@/lib/calendar/reminders";

/** "+ New event" and the assistant's reminder card: saved as the signed-in person. */
export async function saveReminderAction(input: ReminderInput): Promise<ReminderSaveResult> {
  return saveReminder(input);
}

/** Delete one of the person's own reminders. */
export async function deleteReminderAction(id: string): Promise<{ ok: boolean }> {
  return deleteReminder(id);
}

/** A meeting's attendee (or a hub admin) sets its weekly day, Central time and length; every calendar reads it on its next load. */
export async function saveScheduleAction(input: ScheduleInput): Promise<ScheduleSaveResult> {
  const r = await saveSchedule(input);
  if (r.ok) revalidatePath("/meetings/calendar");
  return r;
}

/** "Only this date": one occurrence's time and length, or cancelled. The meeting's other attendees are told. */
export async function saveOccurrenceAction(input: OccurrenceInput): Promise<ScheduleSaveResult> {
  const r = await saveOccurrence(input);
  if (r.ok) revalidatePath("/meetings/calendar");
  return r;
}

export type CalendarPanelData =
  | { ok: true; month: string; today: string; view: CalendarView; meetings: MeetingDetails[]; canEditSchedules: boolean }
  | { ok: false };

/**
 * The Calendar panel docked on the right (CalendarPanel.tsx): one month, read exactly as the Calendar page reads it
 * (loadMyCalendar, loadMySchedules), as the signed-in person. Null month: this month.
 */
export async function loadCalendarPanelAction(month: string | null): Promise<CalendarPanelData> {
  const today = centralToday();
  const m = month && isMonth(month) ? month : monthOf(today);
  const { from, to } = monthGrid(m);
  try {
    const [result, schedules] = await Promise.all([loadMyCalendar(from, to), loadMySchedules()]);
    if (!result.ok) return { ok: false };
    return { ok: true, month: m, today, view: result.view, meetings: schedules.ok ? schedules.meetings : [], canEditSchedules: schedules.ok && schedules.canEdit };
  } catch {
    return { ok: false };
  }
}
