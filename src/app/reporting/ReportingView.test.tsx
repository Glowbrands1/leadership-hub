import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FIXTURE_REJECTIONS, FIXTURE_STATUS, fixtureComp, fixtureSales } from "@/lib/reporting/fixture-data";
import { ReportingView, type ReportingViewProps } from "./ReportingView";

const base: ReportingViewProps = {
  tab: "sales", status: FIXTURE_STATUS, dates: ["2026-11-01", "2026-10-31"], asOf: "2026-11-01", rows: fixtureSales("2026-11-01"),
  rejections: FIXTURE_REJECTIONS.sales_totals, receivedAt: "2026-11-02T13:05:00Z", sheet: "mtd", stem: null, company: null, todayIso: "2026-11-02",
};

describe("ReportingView", () => {
  it("shows the as-of date, the received date and 'salons not shown: N (not in mapping)'", () => {
    render(<ReportingView {...base} />);
    expect(screen.getByTestId("as-of")).toHaveTextContent("As of Nov 1, 2026");
    expect(screen.getByTestId("not-shown")).toHaveTextContent("Salons not shown: 2 (not in mapping)");
    expect(screen.queryByTestId("stale")).toBeNull();
  });

  it("lists the unmapped salons by name with their counts, nothing guessed", () => {
    render(<ReportingView {...base} />);
    const list = screen.getByTestId("not-in-mapping");
    expect(within(list).getByText("Fixture Unmapped West")).toBeInTheDocument();
    expect(list).toHaveTextContent("12 figures");
  });

  it("says 0 and hides the list when every salon is mapped", () => {
    render(<ReportingView {...base} rejections={[]} />);
    expect(screen.getByTestId("not-shown")).toHaveTextContent(/^Salons not shown: 0$/);
    expect(screen.queryByTestId("not-in-mapping")).toBeNull();
  });

  it("Spa: roster salons with no company are counted in 'not shown' and listed, never dropped silently", () => {
    const spaStatus = FIXTURE_STATUS.map((s) => (s.family === "spa_engagement" ? { ...s, last_success_at: "2026-11-02T13:05:00Z", as_of: "2026-11-01", skipped_blank_company: 3 } : s));
    render(<ReportingView {...base} tab="spa" status={spaStatus} rows={[{ salon_code: "FX-ALP", salon_name: "Fixture Alpha", company: "Fixture Holdings", report_date: "2026-11-01", metric_code: "spa_sessions", value: 5, received_at: "x" }]} rejections={[]} />);
    expect(screen.getByTestId("not-shown")).toHaveTextContent("Salons not shown: 3 (not in mapping)");
    expect(screen.getByTestId("skipped-blank")).toHaveTextContent("3 salons");
  });

  it("flags a report that is older than its cadence", () => {
    render(<ReportingView {...base} todayIso="2026-11-10" />);
    expect(screen.getByTestId("stale")).toHaveTextContent("9 days old");
  });

  it("renders salon rows with company, formatted figures, and averages that say they are averages", () => {
    render(<ReportingView {...base} />);
    const table = screen.getByTestId("data-table");
    expect(within(table).getByText("Fixture Alpha")).toBeInTheDocument();
    expect(within(table).getAllByText("Fixture Holdings").length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/^\$[\d,]+\.\d{2}$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/averages across the salons in the report, not totals/)).toBeInTheDocument();
    expect(within(screen.getByTestId("summary-table")).getByText("All Salons")).toBeInTheDocument();
  });

  it("has a company filter listing every company, and a date picker only when there is more than one date", () => {
    render(<ReportingView {...base} />);
    const company = screen.getByLabelText("Company");
    expect(within(company).getAllByRole("option").map((o) => o.textContent)).toEqual(["All companies", "Fixture Holdings", "Sample Partners"]);
    expect(screen.getByLabelText("Report date")).toBeInTheDocument();
    render(<ReportingView {...base} dates={["2026-11-01"]} />);
    expect(screen.getAllByLabelText("Report date")).toHaveLength(1);
  });

  it("Comp Report offers sheet and measure choices", () => {
    render(<ReportingView {...base} tab="comp" rows={fixtureComp()} dates={["2026-10-31"]} asOf="2026-10-31" rejections={FIXTURE_REJECTIONS.comp_report} todayIso="2026-11-02" stem="total_tans" />);
    expect(screen.getByLabelText("Sheet")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Measure")).getAllByRole("option")).toHaveLength(8);
    expect(screen.getByTestId("not-shown")).toHaveTextContent("Salons not shown: 1");
  });

  it("no-data state: no report yet, with the reason the last delivery was refused", () => {
    render(<ReportingView {...base} tab="spa" asOf={null} dates={[]} rows={[]} rejections={[]} receivedAt={null} />);
    expect(screen.getByTestId("no-data")).toHaveTextContent("No Spa report has arrived yet");
    expect(screen.queryByTestId("data-table")).toBeNull();
  });

  it("a switched-off family says so instead of 'waiting'", () => {
    render(<ReportingView {...base} tab="spa" asOf={null} dates={[]} rows={[]} rejections={[]} receivedAt={null} status={FIXTURE_STATUS.map((s) => (s.family === "spa_engagement" ? { ...s, enabled: false } : s))} />);
    expect(screen.getByTestId("no-data")).toHaveTextContent("Spa is not switched on");
  });

  it("explains a refused latest delivery in plain words while keeping the previous figures", () => {
    render(<ReportingView {...base} status={FIXTURE_STATUS.map((s) => (s.family === "sales_totals" ? { ...s, last_failure_reason: "unknown_metric", last_failure_at: "2026-11-03T00:00:00Z" } : s))} />);
    expect(screen.getByTestId("last-failure")).toHaveTextContent("a column the hub does not know yet");
  });

  it("labels synthetic fixture data so it cannot be mistaken for real figures", () => {
    render(<ReportingView {...base} synthetic />);
    expect(screen.getByTestId("synthetic-banner")).toHaveTextContent("not real figures");
  });

  it("Comp Report opens on a sheet that has data and says so when the asked-for sheet is empty", () => {
    const rows = fixtureComp().filter((r) => r.sheet !== "mtd");
    render(<ReportingView {...base} tab="comp" rows={rows} sheet="mtd" />);
    expect(screen.getByLabelText("Sheet")).toHaveValue("ytd");
    expect(screen.getByTestId("sheet-fallback")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Sheet")).queryAllByRole("option")).toHaveLength(2);
  });

  it("Comp Report with no sheet asked for shows the first sheet that has data (YTD here), without a notice", () => {
    const rows = fixtureComp().filter((r) => r.sheet !== "mtd");
    render(<ReportingView {...base} tab="comp" rows={rows} sheet={null} />);
    expect(screen.getByLabelText("Sheet")).toHaveValue("ytd");
    expect(screen.queryByTestId("sheet-fallback")).toBeNull();
  });
});
