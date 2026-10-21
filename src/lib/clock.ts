/**
 * Mock data is anchored to a fixed "as of" date so statuses (HVAC due dates,
 * lease notices, next L10) are deterministic across builds, tests and previews.
 * Swap for the real current date once live data is connected.
 */
export const AS_OF = "2026-10-21";

export const MEETING_DAY = 2; // Tuesday (0 = Sunday)
export const MEETING_TIME = "9:00 AM";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function weekdayName(dayIndex: number): string {
  return WEEKDAYS[dayIndex];
}
