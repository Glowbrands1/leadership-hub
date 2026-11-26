import { MAX_RANGE_DAYS } from "./types";

/**
 * Date ranges for the calendar, always as Central calendar days (YYYY-MM-DD). Pure functions.
 */
const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isIsoDate(s: unknown): s is string {
  return typeof s === "string" && ISO.test(s) && toIso(toMs(s)) === s;
}

export function addDays(iso: string, days: number): string {
  return toIso(toMs(iso) + days * DAY_MS);
}

/** A valid range: both real dates, `to` not before `from`, at most MAX_RANGE_DAYS apart. */
export function validRange(from: unknown, to: unknown): from is string {
  if (!isIsoDate(from) || !isIsoDate(to)) return false;
  const days = (toMs(to) - toMs(from)) / DAY_MS;
  return days >= 0 && days <= MAX_RANGE_DAYS;
}

/** The Monday of the week holding `iso`. */
export function mondayOf(iso: string): string {
  const day = new Date(toMs(iso)).getUTCDay();
  return addDays(iso, -((day + 6) % 7));
}

/** The calendar's default window: this week's Monday plus `weeks` full weeks (Monday..Sunday). */
export function defaultRange(todayIso: string, weeks = 4): { from: string; to: string } {
  const from = mondayOf(todayIso);
  return { from, to: addDays(from, weeks * 7 - 1) };
}
