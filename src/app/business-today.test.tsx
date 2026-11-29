import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * "Today" is the Central business day (America/Chicago), as on Home (businessDate()), never the UTC date: from 6 PM CST
 * (7 PM CDT) UTC is already tomorrow. 21:30 CST on Friday 27 Nov 2026 is 03:30 UTC on Saturday 28 Nov.
 */
const EVENING_CT = new Date("2026-11-28T03:30:00Z");

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/reporting/data.server", () => ({
  loadReporting: async () => ({ state: "ready", status: null, dates: [], asOf: null, rows: [], rejections: [], receivedAt: null }),
}));
vi.mock("@/lib/reporting/show", () => ({ reportingFixtureMode: () => false }));
vi.mock("./reporting/ReportingView", () => ({ ReportingView: () => null }));
vi.mock("./leases/actions", () => ({ listLeaseBookUpdates: vi.fn(async () => ({ ok: true, data: [] })), approveLeaseBookUpdate: vi.fn(), rejectLeaseBookUpdate: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("today is the Central business day", () => {
  it("Reporting passes the Central date, not the UTC one, in the evening", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(EVENING_CT);
    const { default: ReportingPage } = await import("./reporting/page");
    const suspense = ReportingPage({ searchParams: Promise.resolve({}) } as never) as ReactElement<{ children: ReactElement }>;
    const content = suspense.props.children as ReactElement<object, (p: object) => Promise<ReactElement<{ todayIso: string }>>>;
    const view = await content.type(content.props);
    expect(view.props.todayIso).toBe("2026-11-27");
  });

  it("the Lease Book counts days left from the Central date in the evening", async () => {
    const { LeaseBook } = await import("./leases/LeaseBook");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(EVENING_CT);
    const live = render(<LeaseBook />).container.textContent;
    cleanup();
    const central = render(<LeaseBook today="2026-11-27" />).container.textContent;
    // Dodge's notice deadline (Oct 2, 2026) was 56 days before Friday 27 Nov, not 57.
    expect(live?.match(/\d+ days past/)?.[0]).toBe(central?.match(/\d+ days past/)?.[0]);
    expect(live === central).toBe(true);
  });
});
