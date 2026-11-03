import { describe, expect, it } from "vitest";
import { LEASE_WARNING_DAYS, leaseFlag, parseLeaseDate } from "./lease";

describe("parseLeaseDate", () => {
  it("accepts a real date as yyyy-mm-dd or m/d/yyyy and nothing else", () => {
    expect(parseLeaseDate("2026-04-30")).toBe("2026-04-30");
    expect(parseLeaseDate("4/30/2026")).toBe("2026-04-30");
    expect(parseLeaseDate(" 12/1/2029 ")).toBe("2029-12-01");
    for (const bad of ["", "TBD", "2026-02-31", "13/1/2026", "April 2026", "2026-4-3", null, undefined, "2026"]) expect(parseLeaseDate(bad)).toBeNull();
  });
});

describe("leaseFlag", () => {
  it("appears only once a real end date is entered", () => {
    for (const bad of ["", "TBD", "month to month", undefined]) expect(leaseFlag(bad, "2026-11-03")).toEqual({ kind: "none" });
  });
  it("counts days remaining, writes expired leases as 'Expired N days ago', and handles today and one day", () => {
    expect(leaseFlag("2026-11-04", "2026-11-03")).toMatchObject({ kind: "days", days: 1, text: "1 day left" });
    expect(leaseFlag("2026-11-03", "2026-11-03")).toMatchObject({ days: 0, text: "Expires today" });
    expect(leaseFlag("2026-11-02", "2026-11-03")).toMatchObject({ days: -1, text: "Expired 1 day ago" });
    expect(leaseFlag("2026-04-30", "2026-11-03")).toMatchObject({ days: -187, text: "Expired 187 days ago" });
    expect(leaseFlag("2029-09-30", "2026-11-03")).toMatchObject({ text: "1062 days left" });
  });
  it("is neutral until a warning window is chosen: no invented threshold", () => {
    expect(LEASE_WARNING_DAYS).toBeNull();
    expect(leaseFlag("2026-04-30", "2026-11-03")).toMatchObject({ warning: false });
    expect(leaseFlag("2026-11-10", "2026-11-03")).toMatchObject({ warning: false });
  });
  it("highlights leases inside the window (and past ones) once a window is set", () => {
    expect(leaseFlag("2026-12-01", "2026-11-03", 30)).toMatchObject({ warning: true });
    expect(leaseFlag("2027-12-01", "2026-11-03", 30)).toMatchObject({ warning: false });
    expect(leaseFlag("2026-04-30", "2026-11-03", 30)).toMatchObject({ warning: true });
    expect(leaseFlag("2026-12-03", "2026-11-03", 30)).toMatchObject({ warning: true }); // exactly 30 days
    expect(leaseFlag("2026-12-04", "2026-11-03", 30)).toMatchObject({ warning: false });
  });
});
