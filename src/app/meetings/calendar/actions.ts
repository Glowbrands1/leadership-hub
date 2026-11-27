"use server";

import { revalidatePath } from "next/cache";
import { deleteReminder, saveOccurrence, saveReminder, saveSchedule } from "@/lib/calendar/data.server";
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
