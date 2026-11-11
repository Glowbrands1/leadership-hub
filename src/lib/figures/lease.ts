import { businessDate, daysUntil } from "@/lib/meetings/dueStatus";

/**
 * The lease expiration flag on Home. It appears ONLY once a lease end date has been entered and reads as a real date (the Salon Details
 * `expires` field is free text, so anything else, including "TBD" or an empty field, shows nothing). The warning window is undecided:
 * LEASE_WARNING_DAYS stays null, so every badge is neutral. Setting it to a number of days (for example 180) is the only change needed to
 * highlight leases at or inside that many days (or already past).
 */
export const LEASE_WARNING_DAYS: number | null = null;

/** A real date written as yyyy-mm-dd or m/d/yyyy, as an ISO date; anything else is null. */
export function parseLeaseDate(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  let iso: string | null = null;
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (a) iso = `${a[1]}-${a[2]}-${a[3]}`;
  else if (b) iso = `${b[3]}-${b[1].padStart(2, "0")}-${b[2].padStart(2, "0")}`;
  return iso && daysUntil(iso, iso) === 0 ? iso : null;
}

export type LeaseFlag = { kind: "none" } | { kind: "days"; days: number; text: string; warning: boolean; endDate: string };

export function leaseFlag(expiresText: string | null | undefined, today: string = businessDate(), warningDays: number | null = LEASE_WARNING_DAYS): LeaseFlag {
  const endDate = parseLeaseDate(expiresText);
  if (!endDate) return { kind: "none" };
  const days = daysUntil(endDate, today);
  if (days === null) return { kind: "none" };
  const text = days < 0 ? `Expired ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} ago` : days === 0 ? "Expires today" : `${days} ${days === 1 ? "day" : "days"} left`;
  return { kind: "days", days, text, warning: warningDays !== null && days <= warningDays, endDate };
}
