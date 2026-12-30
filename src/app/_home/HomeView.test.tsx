import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeQuestion } from "./AssistantPanel";
import { HomeView } from "./HomeView";

describe("Home", () => {
  // CHANGED with the real location list: these two tests used the sample locations (Omaha West, Overland Park ...).
  it("lists all 22 real locations split by company, and filters by company and by state, with South Dakota added", async () => {
    const user = userEvent.setup();
    render(<HomeView />);
    const section = screen.getByRole("region", { name: "Locations" });
    const rows = () => screen.queryAllByRole("table").flatMap((t) => within(t).getAllByRole("row").slice(1));
    expect(within(screen.getByRole("table", { name: "Sun Tan City locations" })).getAllByRole("row").slice(1)).toHaveLength(15);
    expect(within(screen.getByRole("table", { name: "Buff City Soap locations" })).getAllByRole("row").slice(1)).toHaveLength(7);
    expect(within(section).queryByText("Omaha West")).toBeNull(); // the sample locations are gone

    await user.selectOptions(screen.getByLabelText("Company"), "buff-city-soap");
    expect(rows()).toHaveLength(7);
    expect(screen.queryByRole("table", { name: "Sun Tan City locations" })).toBeNull();
    await user.selectOptions(screen.getByLabelText("Company"), "ALL");

    await user.selectOptions(screen.getByLabelText("Region"), "SD");
    expect(rows().map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["Sioux FallsWoven 264", "Dawley Farms"]);
    await user.selectOptions(screen.getByLabelText("Company"), "sun-tan-city");
    expect(within(section).getByText("No locations match these filters.")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Company"), "ALL");
    await user.selectOptions(screen.getByLabelText("Region"), "MO");
    expect(rows()).toHaveLength(4);
    expect(screen.getByLabelText("Region")).toHaveTextContent("South Dakota");
  });

  it("each row carries its state under its own company's table; the same town appears once per company", () => {
    render(<HomeView />);
    for (const name of ["Sun Tan City locations", "Buff City Soap locations"]) {
      const grand = within(screen.getByRole("table", { name })).getByRole("row", { name: /Grand Island/ });
      expect(within(grand).getAllByRole("cell")[1].textContent).toBe("NE");
    }
  });

  // CHANGED with the Home/Financials build: the COGS and L10 ITEMS columns, the sample key-number cards, the Period chip and the real-MTD
  // Revenue/Tans cards are gone; Home now has the two year-to-date revenue cards and a Leases column.
  it("links Sun Tan City salons to their HVAC and floorplan pages and their lease in the STC Lease Book; Buff City Soap rows link to their lease in the BCS Lease Book", () => {
    render(<HomeView />);
    const lawrence = screen.getByRole("row", { name: /Lawrence/ });
    expect(within(lawrence).getByRole("link", { name: "HVAC records for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=hvac");
    expect(within(lawrence).getByRole("link", { name: "Floorplan for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=plan");
    expect(within(lawrence).getByRole("link", { name: "Lease for Lawrence" })).toHaveAttribute("href", "/leases/stc?salon=KS-LAW");
    const sioux = screen.getByRole("row", { name: /Sioux Falls/ });
    expect(within(sioux).getAllByRole("link")).toHaveLength(1);
    expect(within(sioux).getByRole("link", { name: "Lease for Sioux Falls" })).toHaveAttribute("href", "/leases/bcs?store=empire");
    expect(within(sioux).queryAllByLabelText("No data")).toHaveLength(0); // no HVAC or Floorplan columns for soap stores
  });

  it("has no COGS or L10 ITEMS column, no sample key numbers and no Period chip", () => {
    render(<HomeView />);
    const heads = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads("Sun Tan City locations")).toEqual(["LOCATION", "STATE", "HVAC", "FLOORPLAN", "LEASES"]);
    expect(heads("Buff City Soap locations")).toEqual(["LOCATION", "STATE", "LEASES"]);
    for (const id of ["kpi-revenue", "kpi-ebitda", "kpi-cogs", "kpi-labor"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByLabelText("Period")).toBeNull();
    expect(screen.queryByText("Sample figures")).toBeNull();
  });

  it("routes assistant questions to Sunny or Bubbles (used by the Leadership Assistant's offline answers)", () => {
    expect(routeQuestion("Which stores are low on lavender soap?")).toBe("Bubbles");
    expect(routeQuestion("Where is the L10 report?")).toBe("Sunny");
    expect(routeQuestion("anything", "Bubbles")).toBe("Bubbles");
  });

  it("has no Ask Sunny · Ask Bubbles panel", () => {
    render(<HomeView />);
    expect(screen.queryByText("Ask Sunny · Ask Bubbles")).toBeNull();
    expect(screen.queryByLabelText("Message")).toBeNull();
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
    const table = screen.getByRole("table", { name: "Sun Tan City locations" });
    expect(within(table).getByRole("columnheader", { name: "MTD SALES" })).toBeInTheDocument();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(15);
    const lawrence = rows.find((r) => within(r).queryByText("Lawrence"))!;
    expect(within(lawrence).getByText("$52,700")).toBeInTheDocument();
    expect(within(lawrence).getByText("1,420")).toBeInTheDocument();
    // Sun Tan City's month figures never spill into the Buff City Soap table.
    expect(within(screen.getByRole("table", { name: "Buff City Soap locations" })).queryByRole("columnheader", { name: "MTD SALES" })).toBeNull();
  });

  it("Buff City Soap has its own period columns: PTD sales, vs 2025, PTD transactions, and MTD sales", () => {
    const bcsPtd = {
      periodStart: "2026-11-23", periodEnd: "2026-12-14", synthetic: false,
      byStore: { "0066": { sales: 30_000, prior: 25_000, transactions: 600 }, "0309": { sales: 10_000, prior: null, transactions: 210 } },
    };
    const bcsMtd = { asOf: "2026-12-14", monthStart: "2026-12-01", sales: { "0066": 21_345.67, "0225": 30_000 }, synthetic: false };
    render(<HomeView reporting={reporting} bcsPtd={bcsPtd} bcsMtd={bcsMtd} todayIso="2026-12-15" />);
    const table = screen.getByRole("table", { name: "Buff City Soap locations" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["LOCATION", "STATE", "LEASES", "PTD SALES", "VS 2025", "PTD TRANS", "MTD SALES"]);
    expect(screen.getByTestId("bcs-mtd-asof")).toHaveTextContent("Period to date: Nov 23, 2026 – Dec 14, 2026");
    expect(screen.getByTestId("bcs-mtd-asof")).toHaveTextContent("MTD: Dec 1, 2026 – Dec 14, 2026");
    const kearney = within(table).getByRole("row", { name: /Kearney/ });
    expect(kearney).toHaveTextContent("$30,000");
    expect(kearney).toHaveTextContent("+20.0%");
    expect(kearney).toHaveTextContent("600");
    expect(kearney).toHaveTextContent("$21,345");
    const dawley = within(table).getByRole("row", { name: /Dawley/ });
    expect(within(dawley).getAllByLabelText("No data")).toHaveLength(2); // 2025 pending, no complete month
    const sioux = within(table).getByRole("row", { name: /Sioux Falls/ });
    expect(sioux).toHaveTextContent("$30,000"); // Sioux Falls is store 0225 in the sales reports (MTD)
    // The Sun Tan City table keeps its month columns.
    expect(within(screen.getByRole("table", { name: "Sun Tan City locations" })).getAllByRole("columnheader").map((h) => h.textContent).slice(-2)).toEqual(["MTD SALES", "MTD TANS"]);
  });

  it("shows Buff City Soap figures without the Sun Tan City report", () => {
    render(<HomeView bcsMtd={{ asOf: "2026-12-14", monthStart: "2026-12-01", sales: { "0066": 100 }, synthetic: true }} />);
    expect(within(screen.getByRole("table", { name: "Buff City Soap locations" })).getByRole("columnheader", { name: "MTD SALES" })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Sun Tan City locations" })).queryByRole("columnheader", { name: "MTD SALES" })).toBeNull();
    expect(screen.queryByTestId("reporting-asof")).toBeNull();
    expect(screen.getByTestId("bcs-mtd-asof")).toHaveTextContent("Synthetic example data");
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
    expect(stc).toHaveTextContent("As of Oct 31");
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
    expect(flag("bcs-omaha-dodge")).toHaveAttribute("data-tone", "red");
    expect(flag("bcs-dawley-farms")).toHaveTextContent("days left");
    expect(flag("bcs-dawley-farms")).toHaveAttribute("data-tone", "neutral");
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
