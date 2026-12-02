import { describe, expect, it } from "vitest";
import { SCHEDULE_INPUT, meetingDetails, onSchedule, scheduleLabel } from "./schedules";

/**
 * A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly.
 * I figured out how to add it to the calendar but I can't figure out how to change the date and time." Every 2 weeks
 * (20261226120000): the same rule as l10._on_schedule. Invented people only.
 */
const ROW = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, start_time: "10:00", minutes: 60 };

describe("every 2 weeks (1 Dec 2026)", () => {
  it("reads every_weeks and first_date; an older database reads as every week", () => {
    expect(meetingDetails([{ ...ROW, every_weeks: 2, first_date: "2026-12-08" }])[0]).toMatchObject({ everyWeeks: 2, firstDate: "2026-12-08" });
    expect(meetingDetails([ROW])[0]).toMatchObject({ everyWeeks: 1, firstDate: null });
  });

  it("says it in words", () => {
    expect(scheduleLabel({ weekday: 2, startTime: "10:00", minutes: 60, everyWeeks: 2 })).toBe("Every other Tuesday at 10:00 AM CT · 60 min");
    expect(scheduleLabel({ weekday: 2, startTime: "10:00", minutes: 60, everyWeeks: 1 })).toBe("Tuesdays at 10:00 AM CT · 60 min");
  });

  it("knows the meeting weeks, both ways from the first date", () => {
    const m = { weekday: 2, everyWeeks: 2 as const, firstDate: "2026-12-08" };
    expect(["2026-11-24", "2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22", "2026-12-09"].map((d) => onSchedule(m, d))).toEqual([true, false, true, false, true, false]);
    expect(onSchedule({ weekday: 2 }, "2026-12-15")).toBe(true);
  });

  it("needs a day and a first date on that day", () => {
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08" }).success).toBe(true);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-09" }).success).toBe(false);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: null, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08" }).success).toBe(false);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60 }).success).toBe(true);
  });
});
