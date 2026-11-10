import { MEETING_DAY, MEETING_TIME } from "./clock";

/**
 * When the next Leadership L10 is. One rule for the Home card (on the server and refreshed in the browser) and the
 * assistant: on meeting day it is today until the meeting starts (MEETING_TIME, Central time); from then on, and on
 * every other day, it is the next MEETING_DAY. Pure functions, no server-only imports.
 */

const DAY_MS = 86_400_000;

/** "9:00 AM" -> 540 (minutes after midnight). */
function minutesOf(time: string): number {
  const m = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 0;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2]);
}
const MEETING_START = minutesOf(MEETING_TIME);

/**
 * The next Leadership L10 (the hub's fixed weekly slot, the same one the Home footer shows). On meeting day it is
 * today until the meeting starts; from its start time on, it is next week's. `minutesNow` is Central time.
 */
export function nextL10(todayIso: string, minutesNow = 0): string {
  const d = new Date(`${todayIso}T12:00:00Z`);
  let delta = (MEETING_DAY - d.getUTCDay() + 7) % 7;
  if (delta === 0 && minutesNow >= MEETING_START) delta = 7;
  return new Date(d.getTime() + delta * DAY_MS).toISOString().slice(0, 10);
}

/** Today's date in Central time (the business's time zone), as YYYY-MM-DD. */
export function centralToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** Minutes after midnight in Central time (0 to 1439). */
export function centralMinutes(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get("hour") % 24) * 60 + get("minute");
}
