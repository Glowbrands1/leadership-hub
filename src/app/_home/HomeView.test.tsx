import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeQuestion } from "./AssistantPanel";
import { HomeView } from "./HomeView";

describe("Home", () => {
  // CHANGED with the real location list: these two tests used the sample locations (Omaha West, Overland Park ...).
  it("lists all 22 real locations and filters by company and by state, with South Dakota added", async () => {
    const user = userEvent.setup();
    render(<HomeView />);
    const table = screen.getByRole("table", { name: "Locations" });
    const rows = () => within(table).getAllByRole("row").slice(1);
    expect(rows()).toHaveLength(22);
    expect(within(table).queryByText("Omaha West")).toBeNull(); // the sample locations are gone

    await user.selectOptions(screen.getByLabelText("Company"), "buff-city-soap");
    expect(rows()).toHaveLength(7);
    await user.selectOptions(screen.getByLabelText("Company"), "ALL");

    await user.selectOptions(screen.getByLabelText("Region"), "SD");
    expect(rows().map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["Sioux FallsWoven 264", "Dawley Farms"]);
    await user.selectOptions(screen.getByLabelText("Company"), "sun-tan-city");
    expect(within(table).getByText("No locations match these filters.")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Company"), "ALL");
    await user.selectOptions(screen.getByLabelText("Region"), "MO");
    expect(rows()).toHaveLength(4);
    expect(screen.getByLabelText("Region")).toHaveTextContent("South Dakota");
  });

  it("each row carries its company and state; the same town appears once per company", () => {
    render(<HomeView />);
    const grand = screen.getAllByRole("row", { name: /Grand Island/ });
    expect(grand).toHaveLength(2);
    expect(grand.map((r) => within(r).getAllByRole("cell").slice(1, 3).map((c) => c.textContent))).toEqual([["Sun Tan City", "NE"], ["Buff City Soap", "NE"]]);
  });

  // CHANGED with the Home/Financials build: the COGS and L10 ITEMS columns, the sample key-number cards, the Period chip and the real-MTD
  // Revenue/Tans cards are gone; Home now has the two year-to-date revenue cards and a Leases column.
  it("links Sun Tan City salons to their HVAC and floorplan pages and their lease in the STC Lease Book; Buff City Soap rows link to their lease in the BCS Lease Book and show a dash for HVAC and Floorplan", () => {
    render(<HomeView />);
    const lawrence = screen.getByRole("row", { name: /Lawrence/ });
    expect(within(lawrence).getByRole("link", { name: "HVAC records for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=hvac");
    expect(within(lawrence).getByRole("link", { name: "Floorplan for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=plan");
    expect(within(lawrence).getByRole("link", { name: "Lease for Lawrence" })).toHaveAttribute("href", "/leases/stc?salon=KS-LAW");
    const sioux = screen.getByRole("row", { name: /Sioux Falls/ });
    expect(within(sioux).getAllByRole("link")).toHaveLength(1);
    expect(within(sioux).getByRole("link", { name: "Lease for Sioux Falls" })).toHaveAttribute("href", "/leases/bcs?store=empire");
    expect(within(sioux).getAllByLabelText("No data")).toHaveLength(2); // HVAC, Floorplan
  });

  it("has no COGS or L10 ITEMS column, no sample key numbers and no Period chip", () => {
    render(<HomeView />);
    const table = screen.getByRole("table", { name: "Locations" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["LOCATION", "COMPANY", "STATE", "HVAC", "FLOORPLAN", "LEASES"]);
    for (const id of ["kpi-revenue", "kpi-ebitda", "kpi-cogs", "kpi-labor"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByLabelText("Period")).toBeNull();
    expect(screen.queryByText("Sample figures")).toBeNull();
  });

  it("routes assistant questions to Sunny or Bubbles", async () => {
    expect(routeQuestion("Which stores are low on lavender soap?")).toBe("Bubbles");
    expect(routeQuestion("Where is the L10 report?")).toBe("Sunny");
    expect(routeQuestion("anything", "Bubbles")).toBe("Bubbles");

    const user = userEvent.setup();
    render(<HomeView />);
    await user.type(screen.getByLabelText("Message"), "Pull last week's ops report{Enter}");
    const convo = screen.getByRole("list", { name: "Conversation" });
    expect(within(convo).getByText("Pull last week's ops report")).toBeInTheDocument();
    expect(within(convo).getByText(/Sunny isn't connected to this preview yet/)).toBeInTheDocument();
  });
});

describe("Home with real Sales Totals figures", () => {
  const reporting = {
    asOf: "2026-11-01", receivedAt: "2026-11-02T13:05:00Z", synthetic: true,
    byLocation: { "stc-0468": { revenue: 52_700, tans: 1_420 }, "stc-0476": { revenue: 56_600, tans: 1_510 } },
  };

  it("has no month-to-date columns and no banner without the report", () => {
    render(<HomeView reporting={null} />);
    expect(screen.queryByTestId("reporting-asof")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "MTD SALES" })).toBeNull();
  });

  it("adds month-to-date columns: real figures for placed locations, dashes for the rest, with the as-of banner", () => {
    render(<HomeView reporting={reporting} todayIso="2026-11-02" />);
    expect(screen.getByTestId("reporting-asof")).toHaveTextContent("as of Nov 1, 2026");
    expect(screen.getByTestId("reporting-synthetic")).toBeInTheDocument();
    expect(screen.queryByTestId("reporting-stale")).toBeNull();
    const table = screen.getByRole("table", { name: "Locations" });
    expect(within(table).getByRole("columnheader", { name: "MTD SALES" })).toBeInTheDocument();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(22);
    const lawrence = rows.find((r) => within(r).queryByText("Lawrence"))!;
    expect(within(lawrence).getByText("$52,700")).toBeInTheDocument();
    expect(within(lawrence).getByText("1,420")).toBeInTheDocument();
    const kearneyBcs = rows.find((r) => within(r).queryByText("Woven 66"))!;
    expect(within(kearneyBcs).getAllByLabelText("No data").length).toBeGreaterThanOrEqual(4);
  });

  it("fills Buff City Soap MTD sales from the BCS daily figures, a dash for tans and for stores with a day missing", () => {
    const bcsMtd = { asOf: "2026-12-14", monthStart: "2026-12-01", sales: { "0066": 21_345.67, "0225": 30_000 }, synthetic: false };
    render(<HomeView reporting={reporting} bcsMtd={bcsMtd} todayIso="2026-12-15" />);
    expect(screen.getByTestId("bcs-mtd-asof")).toHaveTextContent("Dec 1, 2026 through Dec 14, 2026");
    const rows = within(screen.getByRole("table", { name: "Locations" })).getAllByRole("row").slice(1);
    const kearney = rows.find((r) => within(r).queryByText("Woven 66"))!;
    expect(within(kearney).getByText("$21,345")).toBeInTheDocument();
    expect(within(kearney).getAllByLabelText("No data")).toHaveLength(3); // HVAC, Floorplan, tans
    const sioux = rows.find((r) => within(r).queryByText("Woven 264"))!;
    expect(within(sioux).getByText("$30,000")).toBeInTheDocument(); // Sioux Falls is store 0225 in the sales reports
    const bellevue = rows.find((r) => within(r).queryByText("Woven 67"))!;
    expect(within(bellevue).getAllByLabelText("No data")).toHaveLength(4); // no complete month: sales dash too
  });

  it("shows the month-to-date columns with only Buff City Soap figures", () => {
    render(<HomeView bcsMtd={{ asOf: "2026-12-14", monthStart: "2026-12-01", sales: { "0066": 100 }, synthetic: true }} />);
    expect(screen.getByRole("columnheader", { name: "MTD SALES" })).toBeInTheDocument();
    expect(screen.queryByTestId("reporting-asof")).toBeNull();
    expect(screen.getByTestId("bcs-mtd-synthetic")).toBeInTheDocument();
  });

  it("flags figures older than a few days", () => {
    render(<HomeView reporting={reporting} todayIso="2026-11-09" />);
    expect(screen.getByTestId("reporting-stale")).toHaveTextContent("8 days old");
  });
});

describe("Home year-to-date revenue cards", () => {
  const ok = { state: "ok", year: 2026, priorYear: 2025, current: 8_934_088, prior: 8_446_515, change: 487_573, pct: 487_573 / 8_446_515, stores: 15, expected: 15, periodEnd: "2026-10-31", period: "ytd" } as const;

  it("shows no cards at all when the person may not read reporting (figures is null)", () => {
    render(<HomeView figures={null} />);
    expect(screen.queryByTestId("revenue-cards")).toBeNull();
  });

  it("shows STC YTD Revenue with the dollar and percent change and an honest Not connected yet for BCS", () => {
    render(<HomeView figures={{ stc: ok, synthetic: false }} />);
    const stc = screen.getByTestId("stc-ytd-revenue");
    expect(within(stc).getByTestId("stc-ytd-value")).toHaveTextContent("$8,934,088");
    const change = within(stc).getByTestId("stc-ytd-change");
    expect(change).toHaveTextContent("Up");
    expect(change).toHaveTextContent("+$487,573");
    expect(change).toHaveTextContent("+5.8%");
    expect(change).toHaveTextContent("vs 2025");
    expect(stc).toHaveTextContent("through Oct 31, 2026");
    const bcs = screen.getByTestId("bcs-ytd-revenue");
    expect(within(bcs).getByTestId("bcs-not-connected")).toHaveTextContent("Not connected yet");
    expect(bcs.textContent).not.toMatch(/\$\d/);
  });
});

describe("Home lease flag", () => {
  it("shows days left once a real lease end date is on file, neutral until a warning window is set; nothing for text that is not a date", () => {
    render(<HomeView todayIso="2026-11-03" leases={{ "KS-LAW": "2026-04-30", "NE-L27": "2029-09-30", "MO-WOR": "TBD", "NE-LO": "" }} />);
    const flag = (id: string) => within(screen.getByTestId(`lease-${id}`)).queryByTestId("lease-flag");
    expect(flag("stc-0468")).toHaveTextContent("Expired 187 days ago");
    expect(flag("stc-0468")).toHaveAttribute("data-warning", "false");
    expect(flag("stc-0310")).toHaveTextContent("days left");
    expect(flag("stc-0306")).toBeNull(); // "TBD"
    expect(flag("stc-0311")).toBeNull(); // empty
    expect(flag("stc-0307")).toBeNull(); // no lease on file
  });

  it("flags Buff City Soap leases from the BCS Lease Book end dates", () => {
    render(<HomeView todayIso="2026-12-15" bcsLeases={{ dodge: "2027-03-31", dawley: "2033-02-28" }} />);
    const flag = (id: string) => within(screen.getByTestId(`lease-${id}`)).queryByTestId("lease-flag");
    expect(flag("bcs-omaha-dodge")).toHaveTextContent("106 days left");
    expect(flag("bcs-dawley-farms")).toHaveTextContent("days left");
    expect(flag("bcs-bellevue")).toBeNull(); // no date passed
  });
});

describe("Home: Next L10 card", () => {
  afterEach(() => vi.useRealTimers());
  it("shows the Leadership L10's real agenda (the meeting page's sections and minutes) and opens that meeting", () => {
    vi.useFakeTimers({ now: new Date("2026-11-15T18:00:00Z") }); // Sunday noon CT: the next one is Monday the 16th
    render(<HomeView nextL10="2026-11-16" />);
    const card = within(screen.getByLabelText("Next L10"));
    expect(card.getByText("Next L10 · Monday, Nov 16 · 9:00 AM CT")).toBeInTheDocument();
    const rows = within(card.getByRole("list", { name: "Leadership L10 agenda" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Segue · Business Best5m", "Scorecard5m", "Rock Review5m", "IDS · Issues70m", "Conclude5m"]);
    expect(card.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/meetings/leadership");
  });
});

describe("Home: Next L10 date", () => {
  it("shows the weekday and date; only the weekday while the date is not known yet", async () => {
    const { nextL10Label } = await import("./HomeView");
    expect(nextL10Label("2026-11-16")).toBe("Monday, Nov 16 · 9:00 AM CT");
    expect(nextL10Label(null)).toBe("Monday · 9:00 AM CT");
  });
});

describe("Home: Next L10 date stays current while the page is open", () => {
  afterEach(() => vi.useRealTimers());
  it("moves to next Monday at 9:00 AM CT on meeting day, without a reload", () => {
    vi.useFakeTimers({ now: new Date("2026-11-16T14:58:30Z") }); // Monday 8:58:30 AM CST
    render(<HomeView nextL10="2026-11-16" />);
    const title = () => within(screen.getByLabelText("Next L10")).getByRole("heading").textContent;
    act(() => void vi.advanceTimersByTime(1));
    expect(title()).toBe("Next L10 · Monday, Nov 16 · 9:00 AM CT");
    act(() => void vi.advanceTimersByTime(60_000)); // 8:59:30
    expect(title()).toBe("Next L10 · Monday, Nov 16 · 9:00 AM CT");
    act(() => void vi.advanceTimersByTime(60_000)); // 9:00:30
    expect(title()).toBe("Next L10 · Monday, Nov 23 · 9:00 AM CT");
  });
  it("fills in the date when the page started without one", () => {
    vi.useFakeTimers({ now: new Date("2026-11-18T16:00:00Z") }); // Wednesday
    render(<HomeView />);
    act(() => void vi.advanceTimersByTime(1));
    expect(within(screen.getByLabelText("Next L10")).getByRole("heading").textContent).toBe("Next L10 · Monday, Nov 23 · 9:00 AM CT");
  });
});
