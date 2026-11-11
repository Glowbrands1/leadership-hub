import { describe, expect, it } from "vitest";
import { centralMinutes, centralToday, nextL10 } from "./next-l10";

const DAY = 86_400_000;
const dayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

describe("next Leadership L10: the rule holds every day of the year", () => {
  it("is always a Monday: today before 9:00 AM CT on a Monday, otherwise the next Monday (2026 and 2027, every day)", () => {
    for (let t = Date.parse("2026-01-01T12:00:00Z"); t <= Date.parse("2027-12-31T12:00:00Z"); t += DAY) {
      const today = new Date(t).toISOString().slice(0, 10);
      for (const minutes of [0, 8 * 60 + 59, 9 * 60, 23 * 60 + 59]) {
        const next = nextL10(today, minutes);
        expect(dayOf(next), `${today} ${minutes}`).toBe(1);
        const gap = daysBetween(today, next);
        if (dayOf(today) === 1) expect(gap, `${today} ${minutes}`).toBe(minutes < 9 * 60 ? 0 : 7);
        else expect(gap >= 1 && gap <= 6, `${today} ${minutes}: ${gap}`).toBe(true);
      }
    }
  });
  it("moves on every Monday at 9:00 AM CT, through month and year ends", () => {
    expect(nextL10("2026-11-16", 8 * 60 + 59)).toBe("2026-11-16");
    expect(nextL10("2026-11-16", 9 * 60)).toBe("2026-11-23");
    expect(nextL10("2026-11-30", 9 * 60)).toBe("2026-12-07");
    expect(nextL10("2026-12-28", 9 * 60)).toBe("2027-01-04");
    expect(nextL10("2026-12-31")).toBe("2027-01-04");
  });
  it("reads the clock in Central time, including the daylight-saving switches", () => {
    // 9:00 AM on the Mondays after each switch: CDT is UTC-5, CST is UTC-6.
    expect([centralToday(new Date("2026-03-09T14:00:00Z")), centralMinutes(new Date("2026-03-09T14:00:00Z"))]).toEqual(["2026-03-09", 540]);
    expect([centralToday(new Date("2026-11-02T15:00:00Z")), centralMinutes(new Date("2026-11-02T15:00:00Z"))]).toEqual(["2026-11-02", 540]);
    // Late Sunday evening in Central time is already Monday in UTC: still Sunday here.
    expect(centralToday(new Date("2026-11-16T05:30:00Z"))).toBe("2026-11-15");
    expect(nextL10(centralToday(new Date("2026-11-16T05:30:00Z")), centralMinutes(new Date("2026-11-16T05:30:00Z")))).toBe("2026-11-16");
  });
});
