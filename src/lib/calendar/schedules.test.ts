import { describe, expect, it } from "vitest";
import { MEETING_LEADER, MEMBERS, FULL_NAMES } from "../meetings/config";
import { SCHEDULE_INPUT, attendeesOf, fixtureScheduleRows, meetingDetails, noDaySet, scheduleLabel } from "./schedules";

const row = (over: Record<string, unknown> = {}) => ({ key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", cadence: "Tuesdays · 90 min", weekday: 2, start_time: "10:00", minutes: 90, tz: "America/Chicago", ...over });

describe("meeting details (docs/calendar-design.md §5d)", () => {
  it("adds the meeting page's attendees, names only, with the leader first", () => {
    const [d] = meetingDetails([row()]);
    const full = (first: string) => FULL_NAMES[first] ?? first;
    expect(d).toMatchObject({ key: "bcs-dm", weekday: 2, startTime: "10:00", minutes: 90, href: "/meetings/bcs-dm", leader: full(MEETING_LEADER["bcs-dm"]) });
    expect(d.attendees[0]).toBe(d.leader);
    expect(new Set(d.attendees)).toEqual(new Set([full(MEETING_LEADER["bcs-dm"]), ...MEMBERS["bcs-dm"].map(full)]));
    expect(d.attendees.length).toBe(new Set(d.attendees).size);
  });

  it("keeps a meeting with no day or time, drops a malformed row, and lists meetings in the meetings page's order", () => {
    const list = meetingDetails([row({ key: "stc-sd-one", name: "SD L10", weekday: null, start_time: null }), row({ key: "leadership", name: "Leadership L10", weekday: 1 }), { key: "BAD KEY", name: "x" }, "nope"]);
    expect(list.map((d) => d.key)).toEqual(["leadership", "stc-sd-one"]);
    expect(noDaySet(list).map((d) => d.key)).toEqual(["stc-sd-one"]);
    expect(meetingDetails(null)).toEqual([]);
  });

  it("an unknown meeting key has no attendees rather than someone else's", () => {
    expect(attendeesOf("not-a-meeting")).toEqual({ leader: null, attendees: [] });
  });

  it("says the schedule in words, and never invents a time", () => {
    expect(scheduleLabel({ weekday: 1, startTime: "09:00", minutes: 90 })).toBe("Mondays at 9:00 AM CT · 90 min");
    expect(scheduleLabel({ weekday: 2, startTime: null, minutes: 60 })).toBe("Tuesdays · time not set · 60 min");
    expect(scheduleLabel({ weekday: null, startTime: "09:00", minutes: 60 })).toBe("No day set");
    expect(scheduleLabel({ weekday: 3, startTime: "13:30", minutes: null })).toBe("Wednesdays at 1:30 PM CT");
  });

  it("accepts only a real day, Central time and length to save", () => {
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-dm", weekday: 1, time: "10:00", minutes: 90 }).success).toBe(true);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-dm", weekday: null, time: null, minutes: null }).success).toBe(true);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-dm", weekday: 7, time: "10:00", minutes: 90 }).success).toBe(false);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-dm", weekday: 1, time: "25:00", minutes: 90 }).success).toBe(false);
    expect(SCHEDULE_INPUT.safeParse({ key: "stc-dm", weekday: 1, time: "10:00", minutes: 2 }).success).toBe(false);
  });

  it("fixture schedules follow the cadence, with only the Leadership L10's time", () => {
    const rows = fixtureScheduleRows([
      { key: "leadership", name: "Leadership L10", cadence: "Mondays · 90 min" },
      { key: "stc-sd-one", name: "SD L10", cadence: "Weekly · 60 min" },
    ]);
    expect(rows).toEqual([
      { key: "leadership", name: "Leadership L10", team: null, weekday: 1, start_time: "09:00", minutes: 90 },
      { key: "stc-sd-one", name: "SD L10", team: null, weekday: null, start_time: null, minutes: 60 },
    ]);
  });
});
