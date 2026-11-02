import { AS_OF, MEETING_DAY } from "./clock";
import { addDays, addMonths, daysBetween, parseIsoDate, toIsoDate } from "./format";
import type { HvacStatus, HvacUnit, Lease, LeaseStatus, Measurable } from "./types";

export const HVAC_DUE_SOON_DAYS = 30;

export function hvacNextDue(unit: HvacUnit): string {
  return addDays(unit.lastService, unit.intervalDays);
}

export function hvacStatus(unit: HvacUnit, asOf = AS_OF): HvacStatus {
  const daysLeft = daysBetween(asOf, hvacNextDue(unit));
  if (daysLeft < 0) return "Overdue";
  if (daysLeft <= HVAC_DUE_SOON_DAYS) return "Due soon";
  return "Current";
}

const HVAC_SEVERITY: Record<HvacStatus, number> = { Current: 0, "Due soon": 1, Overdue: 2 };

/** A location is only as current as its worst unit. */
export function worstHvacStatus(units: HvacUnit[], asOf = AS_OF): HvacStatus {
  return units.reduce<HvacStatus>((worst, unit) => {
    const s = hvacStatus(unit, asOf);
    return HVAC_SEVERITY[s] > HVAC_SEVERITY[worst] ? s : worst;
  }, "Current");
}

export const NOTICE_SOON_DAYS = 90;

export function leaseStatus(lease: Pick<Lease, "expires" | "noticeDue">, asOf = AS_OF): LeaseStatus {
  const noticeIn = daysBetween(asOf, lease.noticeDue);
  if (noticeIn >= 0 && noticeIn <= NOTICE_SOON_DAYS) return "Notice soon";
  if (lease.expires <= addMonths(asOf, 12)) return "Expiring";
  return "Active";
}

export function isExpiringWithin12Months(lease: Pick<Lease, "expires">, asOf = AS_OF): boolean {
  return lease.expires >= asOf && lease.expires <= addMonths(asOf, 12);
}

export function isNoticeDueWithin90Days(lease: Pick<Lease, "noticeDue">, asOf = AS_OF): boolean {
  const days = daysBetween(asOf, lease.noticeDue);
  return days >= 0 && days <= NOTICE_SOON_DAYS;
}

export function measurableOnTrack(m: Pick<Measurable, "goal" | "direction" | "bidirectional">, value: number): boolean {
  if (m.bidirectional) return true;
  return m.direction === "atLeast" ? value >= m.goal : value <= m.goal;
}

/** Next weekly L10 on MEETING_DAY, strictly after `asOf` unless asOf is the meeting day. */
export function nextMeetingDate(asOf = AS_OF): string {
  const date = parseIsoDate(asOf);
  const delta = (MEETING_DAY - date.getUTCDay() + 7) % 7;
  date.setUTCDate(date.getUTCDate() + delta);
  return toIsoDate(date);
}
