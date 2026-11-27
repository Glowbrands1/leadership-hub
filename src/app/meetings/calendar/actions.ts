"use server";

import { revalidatePath } from "next/cache";
import { deleteReminder, saveReminder, saveSchedule } from "@/lib/calendar/data.server";
import type { ScheduleInput, ScheduleSaveResult } from "@/lib/calendar/schedules";
import type { ReminderInput, ReminderSaveResult } from "@/lib/calendar/reminders";

/** "+ New event" and the assistant's reminder card: saved as the signed-in person. */
export async function saveReminderAction(input: ReminderInput): Promise<ReminderSaveResult> {
  return saveReminder(input);
}

/** Delete one of the person's own reminders. */
export async function deleteReminderAction(id: string): Promise<{ ok: boolean }> {
  return deleteReminder(id);
}

/** A hub admin sets a meeting's day, Central time and length; every calendar reads it on its next load. */
export async function saveScheduleAction(input: ScheduleInput): Promise<ScheduleSaveResult> {
  const r = await saveSchedule(input);
  if (r.ok) revalidatePath("/meetings/calendar");
  return r;
}
