import { describe, expect, it } from "vitest";
import { LOCATIONS } from "./data/locations";
import { hvacNextDue, hvacStatus, leaseStatus, measurableOnTrack, nextMeetingDate, worstHvacStatus } from "./status";

const unit = (lastService: string) => ({ id: "u", label: "RTU 1", lastService, intervalDays: 180 });

describe("HVAC status", () => {
  it("computes next due from the service interval", () => {
    expect(hvacNextDue(unit("2026-01-01"))).toBe("2026-06-30");
  });

  it("is Current, Due soon or Overdue relative to the as-of date", () => {
    expect(hvacStatus(unit("2026-08-14"), "2026-10-21")).toBe("Current");
    expect(hvacStatus(unit("2026-05-05"), "2026-10-21")).toBe("Due soon"); // due 11/01
    expect(hvacStatus(unit("2026-03-30"), "2026-10-21")).toBe("Overdue"); // due 09/26
  });

  it("rolls a location up to its worst unit", () => {
    const overland = LOCATIONS.find((l) => l.id === "overland-park")!;
    expect(worstHvacStatus(overland.hvac)).toBe("Overdue");
    expect(worstHvacStatus([unit("2026-08-14"), unit("2026-05-05")], "2026-10-21")).toBe("Due soon");
    expect(worstHvacStatus([], "2026-10-21")).toBe("Current");
  });
});

describe("lease status", () => {
  it("flags notices due within 90 days first", () => {
    expect(leaseStatus({ noticeDue: "2026-11-30", expires: "2027-05-31" }, "2026-10-21")).toBe("Notice soon");
  });
  it("flags leases expiring within 12 months", () => {
    expect(leaseStatus({ noticeDue: "2027-01-31", expires: "2027-03-31" }, "2026-10-21")).toBe("Expiring");
  });
  it("is Active otherwise", () => {
    expect(leaseStatus({ noticeDue: "2028-08-31", expires: "2029-02-28" }, "2026-10-21")).toBe("Active");
  });
});

describe("scorecard goals", () => {
  it("respects goal direction", () => {
    expect(measurableOnTrack({ goal: 120, direction: "atLeast" }, 120)).toBe(true);
    expect(measurableOnTrack({ goal: 120, direction: "atLeast" }, 119)).toBe(false);
    expect(measurableOnTrack({ goal: 40, direction: "atMost" }, 44)).toBe(false);
    expect(measurableOnTrack({ goal: 40, direction: "atMost" }, 36)).toBe(true);
  });
});

describe("next meeting", () => {
  it("finds the next Monday (the Leadership L10 meets Mondays)", () => {
    expect(nextMeetingDate("2026-10-21")).toBe("2026-10-26"); // Wednesday -> Monday
    expect(nextMeetingDate("2026-10-26")).toBe("2026-10-26"); // meeting day itself
  });
});
