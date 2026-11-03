import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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

  it("links Sun Tan City salons to their HVAC and floorplan pages; Buff City Soap stores and missing data show a dash, never numbers", () => {
    render(<HomeView />);
    const lawrence = screen.getByRole("row", { name: /Lawrence/ });
    expect(within(lawrence).getByRole("link", { name: "HVAC records for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=hvac");
    expect(within(lawrence).getByRole("link", { name: "Floorplan for Lawrence" })).toHaveAttribute("href", "/salon/details?salon=KS-LAW&tab=plan");
    const sioux = screen.getByRole("row", { name: /Sioux Falls/ });
    expect(within(sioux).queryByRole("link")).toBeNull();
    for (const row of screen.getAllByRole("row").slice(1)) {
      const cells = within(row).getAllByRole("cell");
      expect(cells[5]).toHaveTextContent("—"); // COGS
      expect(cells[6]).toHaveTextContent("—"); // L10 items
      expect(cells[5].textContent).not.toMatch(/\d/);
    }
  });

  it("labels the four key numbers as sample figures and still filters them by period", async () => {
    const user = userEvent.setup();
    render(<HomeView />);
    for (const id of ["kpi-revenue", "kpi-ebitda", "kpi-cogs", "kpi-labor"]) expect(within(screen.getByTestId(id)).getByText("Sample figures")).toBeInTheDocument();
    const weekRevenue = screen.getByTestId("kpi-revenue").textContent;
    await user.selectOptions(screen.getByLabelText("Region"), "MO");
    expect(screen.getByTestId("kpi-revenue").textContent).not.toBe(weekRevenue);
    await user.selectOptions(screen.getByLabelText("Period"), "ytd");
    expect(screen.getByTestId("kpi-revenue")).toHaveTextContent(/\$\d/);
    await user.selectOptions(screen.getByLabelText("Region"), "SD");
    expect(screen.getByTestId("kpi-revenue")).toHaveTextContent("—"); // no sample data for South Dakota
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

  it("is exactly today's Home when there are no figures (sample Revenue, no extra columns, no banner)", () => {
    render(<HomeView reporting={null} />);
    expect(screen.getByTestId("kpi-revenue")).toHaveTextContent("Sample figures");
    expect(screen.queryByTestId("kpi-tans-real")).toBeNull();
    expect(screen.queryByTestId("reporting-asof")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "MTD REVENUE" })).toBeNull();
  });

  it("replaces Revenue with the real month-to-date sum and says how many locations it covers; EBITDA, COGS and Labor stay sample figures", () => {
    render(<HomeView reporting={reporting} todayIso="2026-11-02" />);
    const revenue = screen.getByTestId("kpi-revenue-real");
    expect(revenue).toHaveTextContent("$109,300");
    expect(revenue).toHaveTextContent("MTD · 2 of 22 locations");
    expect(screen.getByTestId("kpi-tans-real")).toHaveTextContent("2,930");
    expect(screen.queryByTestId("kpi-revenue")).toBeNull();
    for (const id of ["kpi-ebitda", "kpi-cogs", "kpi-labor"]) expect(screen.getByTestId(id)).toHaveTextContent("Sample figures");
    expect(screen.getByTestId("reporting-asof")).toHaveTextContent("as of Nov 1, 2026");
    expect(screen.getByTestId("reporting-synthetic")).toBeInTheDocument();
    expect(screen.queryByTestId("reporting-stale")).toBeNull();
  });

  it("adds month-to-date columns: real figures for placed locations, dashes for the rest", () => {
    render(<HomeView reporting={reporting} />);
    const table = screen.getByRole("table", { name: "Locations" });
    expect(within(table).getByRole("columnheader", { name: "MTD REVENUE" })).toBeInTheDocument();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(22);
    const lawrence = rows.find((r) => within(r).queryByText("Lawrence"))!;
    expect(within(lawrence).getByText("$52,700")).toBeInTheDocument();
    expect(within(lawrence).getByText("1,420")).toBeInTheDocument();
    const kearneyBcs = rows.find((r) => within(r).queryByText("Woven 66"))!;
    expect(within(kearneyBcs).getAllByLabelText("No data").length).toBeGreaterThanOrEqual(4);
  });

  it("the sums follow the company and region filters", async () => {
    const user = userEvent.setup();
    render(<HomeView reporting={reporting} />);
    await user.selectOptions(screen.getByLabelText("Region"), "KS");
    expect(screen.getByTestId("kpi-revenue-real")).toHaveTextContent("$109,300");
    expect(screen.getByTestId("kpi-revenue-real")).toHaveTextContent("2 of 4 locations");
    await user.selectOptions(screen.getByLabelText("Company"), "buff-city-soap");
    expect(screen.getByTestId("kpi-revenue-real")).toHaveTextContent("—");
  });

  it("flags figures older than a few days", () => {
    render(<HomeView reporting={reporting} todayIso="2026-11-09" />);
    expect(screen.getByTestId("reporting-stale")).toHaveTextContent("8 days old");
  });
});

