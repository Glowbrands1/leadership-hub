"use server";

import { deleteReminder, saveReminder } from "@/lib/calendar/data.server";
import type { ReminderInput, ReminderSaveResult } from "@/lib/calendar/reminders";

/** "+ New event" and the assistant's reminder card: saved as the signed-in person. */
export async function saveReminderAction(input: ReminderInput): Promise<ReminderSaveResult> {
  return saveReminder(input);
}

/** Delete one of the person's own reminders. */
export async function deleteReminderAction(id: string): Promise<{ ok: boolean }> {
  return deleteReminder(id);
}
