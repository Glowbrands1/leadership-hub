import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatHeld } from "@/lib/meetings/doc";
import { quarterLabel, reportDate } from "@/lib/meetings/report";
import { formatLongDate } from "@/lib/format";
import { FIXTURE_REJECTIONS, FIXTURE_STATUS, fixtureSales } from "@/lib/reporting/fixture-data";
import { ReportingView } from "@/app/reporting/ReportingView";

/*
 * The owner: "timezone is in CT for all". Every date a person sees is the Central date (America/Chicago), whatever the
 * browser's or the server's zone: an instant from 6 PM CST on is already tomorrow in UTC. A bare YYYY-MM-DD date never
 * shifts. 11:30 PM CST on 31 Dec 2026 is 05:30 UTC on 1 Jan 2027.
 */
const NEW_YEARS_EVE_CT = "2027-01-01T05:30:00Z";

describe("Central Time for every date a person sees", () => {
  it("a recap held on New Year's Eve evening is dated that day (recaps page, meeting report)", () => {
    expect(formatHeld(NEW_YEARS_EVE_CT)).toBe("Dec 31, 2026");
    expect(formatHeld("2026-10-26T16:23:24.355+00:00")).toBe("Oct 26, 2026");
  });

  it("the meeting report's date and quarter, printed that evening, are still 31 Dec and Q4 2026", () => {
    expect(reportDate(new Date(NEW_YEARS_EVE_CT))).toBe("12-31-2026");
    expect(quarterLabel(new Date(NEW_YEARS_EVE_CT))).toBe("Q4 2026");
    expect(reportDate(new Date("2026-07-04T15:00:00Z"))).toBe("07-04-2026");
    expect(quarterLabel(new Date("2026-07-04T15:00:00Z"))).toBe("Q3 2026");
  });

  it("Reporting's 'Received' date is the Central day the email arrived (9:05 PM CST on 2 Nov is 3 Nov in UTC)", () => {
    render(
      <ReportingView
        tab="sales" status={FIXTURE_STATUS} dates={["2026-11-01"]} asOf="2026-11-01" rows={fixtureSales("2026-11-01")}
        rejections={FIXTURE_REJECTIONS.sales_totals} receivedAt="2026-11-03T03:05:00Z" sheet="mtd" stem={null} company={null} todayIso="2026-11-02"
      />,
    );
    expect(screen.getByText(/^Received /)).toHaveTextContent("Received 11/02/2026");
  });

  it("a bare calendar date never shifts", () => {
    expect(formatLongDate("2026-12-31")).toBe("Dec 31, 2026");
  });
});
