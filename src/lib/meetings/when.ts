const BUSINESS_TIME_ZONE = "America/Chicago";

/** "Mon, Oct 26, 2026, 3:00 PM CT": a saved time in the company's time zone, always labelled CT (the owner, 18 Nov 2026: everything in CT). */
export function formatCentral(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "an unknown time";
  return new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TIME_ZONE, weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })
    .format(d)
    .replace(/ C[SD]T$/, " CT");
}

/** The calendar day (YYYY-MM-DD) a saved time falls on in the company's time zone (a 9 PM CT meeting stays on its own day). */
export function centralDate(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Monday..Sunday (YYYY-MM-DD) of the week holding a calendar day, and of the week before it. */
export function centralWeeks(todayIso: string): { thisWeek: [string, string]; lastWeek: [string, string] } {
  const [y, m, d] = todayIso.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { thisWeek: [day(monday), day(monday + 6 * 86_400_000)], lastWeek: [day(monday - 7 * 86_400_000), day(monday - 86_400_000)] };
}
