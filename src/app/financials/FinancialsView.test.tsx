import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { CompRow } from "@/lib/reporting/view-model";
import { MEASURE_ORDER, STC_SALONS, chainRevenue, STC_SALON_CODES } from "@/lib/figures/comp";
import { FinancialsView, type FinancialsData } from "./FinancialsView";

const row = (code: string, sheet: string, metric: string, year: number, value: number, periodEnd: string): CompRow => ({
  salon_code: code, salon_name: code, company: "Sun Tan City", sheet, period_end: periodEnd, metric_code: metric, basis_year: year, value, received_at: "x",
});
function sheet(name: "ytd" | "rolling" | "mtd", periodEnd: string, years: [number, number], measures: readonly string[]) {
  const rows: CompRow[] = [];
  STC_SALONS.forEach((s, i) => {
    for (const m of measures) {
      rows.push(row(s.code, name, m, years[0], 1000 + i, periodEnd), row(s.code, name, m, years[1], 900 + i, periodEnd), row(s.code, name, `${m}_pct_change`, years[1], 0.05, periodEnd));
    }
  });
  return { periodEnd, rows };
}
const ytd = sheet("ytd", "2026-10-31", [2026, 2025], MEASURE_ORDER);
const data = (over: Partial<FinancialsData> = {}): FinancialsData => ({
  stc: chainRevenue(ytd.rows, STC_SALON_CODES),
  synthetic: false,
  ytd,
  rolling: sheet("rolling", "2026-10-31", [2026, 2025], ["eft_revenue", "total_revenue", "total_tans", "unique_tanners"]),
  mtd: null,
  descriptors: { "KS-LAW": { rank: 194, quintile: "Fourth 20%" } },
  dates: ["2026-10-31", "2026-10-29"],
  descriptorsDate: "2026-09-13",
  ...over,
});

describe("Financials", () => {
  it("has the two revenue cards, the three selectors, and none of the old cards, P&L, trend or COGS blocks", () => {
    render(<FinancialsView data={data()} />);
    expect(screen.getByTestId("stc-ytd-revenue")).toBeInTheDocument();
    expect(screen.getByTestId("bcs-not-connected")).toHaveTextContent("Not connected yet");
    for (const label of ["Brand", "Store", "Report date", "Year"]) expect(screen.getByLabelText(label)).toBeInTheDocument();
    for (const gone of [/Profit and loss/, /EBITDA/, /COGS/, /Labor/, /Revenue trend/]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByLabelText("Period")).toBeNull();
    expect(screen.queryByLabelText("Region")).toBeNull();
  });

  it("the year selector is modelled on Ask Sunny: the current year by default, 2025 and 2024 for reference", () => {
    render(<FinancialsView data={data()} />);
    const year = screen.getByLabelText("Year") as HTMLSelectElement;
    expect(year.value).toBe("2026");
    expect(within(year).getAllByRole("option").map((o) => o.textContent)).toEqual(["2026 (current)", "2025", "2024"]);
  });

  it("the top cards always show current YTD against last year, whatever year is selected", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    const before = screen.getByTestId("stc-ytd-revenue").textContent;
    await user.selectOptions(screen.getByLabelText("Year"), "2024");
    expect(screen.getByTestId("stc-ytd-revenue").textContent).toBe(before);
    expect(screen.getByTestId("stc-ytd-revenue")).toHaveTextContent("vs 2025");
  });

  it("after choosing a store shows its YTD and MTD comp reports with Ask Sunny's columns, order and names", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    expect(screen.getByText(/Select a store to see its year-to-date and month-to-date comp reports/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Store"), "KS-LAW");
    const table = screen.getByRole("table", { name: "Year-to-date comp report: Lawrence" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["MEASURE", "2026", "2025", "CHANGE (%)"]);
    expect(within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("rowheader")[0].textContent)).toEqual(["OTC Revenue", "EFT Revenue", "Total Revenue", "UV Tans", "Sunless Tans", "Spa Sessions", "Unique Tanners", "Total Tans"]);
    const total = within(table).getByRole("row", { name: /Total Revenue/ });
    expect(total).toHaveTextContent("$1,012.00"); // Lawrence is the 13th Sun Tan City salon in the list: 1000 + 12
    expect(total).toHaveTextContent("+5.0%");
    expect(total).not.toHaveTextContent("#194"); // rank is shown once above the tables, not on every row
    const mtd = screen.getByRole("table", { name: "Month-to-date comp report: Lawrence" });
    // The month-to-date sheet carries four measures only; a measure it lacks is simply not listed (never a zero).
    expect(within(mtd).getAllByRole("row").slice(1)).toHaveLength(4);
  });

  it("says plainly what is not available: YTD against 2024, and a month-to-date sheet that has not been loaded", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data({ rolling: null })} />);
    await user.selectOptions(screen.getByLabelText("Store"), "KS-LAW");
    expect(screen.getByTestId("mtd-not-loaded")).toHaveTextContent("has not been loaded yet");
    await user.selectOptions(screen.getByLabelText("Year"), "2024");
    expect(screen.getByTestId("ytd-2024-unavailable")).toHaveTextContent("Not available");
    expect(screen.queryByRole("table", { name: /Year-to-date/ })).toBeNull();
  });

  it("Buff City Soap is Not connected yet everywhere: no store, no comp table, no figure", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    expect(screen.getByTestId("bcs-comp-not-connected")).toHaveTextContent("Not connected yet");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByLabelText("Store")).toHaveTextContent("Not connected yet");
  });

  it("a reference year (2025) shows one column with no change, an honest 'Unavailable' for what the report lacks", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    await user.selectOptions(screen.getByLabelText("Store"), "KS-LAW");
    await user.selectOptions(screen.getByLabelText("Year"), "2025");
    const table = screen.getByRole("table", { name: "Year-to-date comp report: Lawrence" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["MEASURE", "2025"]);
  });

  it("shows revenue rank and quintile ONCE, above the tables, with the date of the report they come from", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    expect(screen.queryByTestId("rank-line")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Store", { exact: true }), "KS-LAW");
    const line = screen.getByTestId("rank-line");
    expect(line).toHaveTextContent("Revenue rank: #194");
    expect(line).toHaveTextContent("Quintile: Fourth 20%");
    expect(line).toHaveTextContent("as of the Sep 13, 2026 report");
    // Neither table repeats it, and the line is not inside either section.
    for (const table of screen.getAllByRole("table")) {
      expect(within(table).queryByText("#194")).toBeNull();
    }
    expect(screen.getAllByText(/Fourth 20%/)).toHaveLength(1);
    expect(screen.getAllByText(/#194/)).toHaveLength(1);
  });

  it("says Unavailable (and implies no date) when the store has no rank or quintile", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data({ descriptors: {}, descriptorsDate: null })} />);
    await user.selectOptions(screen.getByLabelText("Store", { exact: true }), "KS-LAW");
    const line = screen.getByTestId("rank-line");
    expect(line).toHaveTextContent("Revenue rank: Unavailable");
    expect(line).toHaveTextContent("Quintile: Unavailable");
    expect(line).not.toHaveTextContent("as of");
  });

  it("All stores: one row per store for the chosen measure, an added-up total row, and a measure selector", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} />);
    expect(screen.queryByLabelText("Measure")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Store", { exact: true }), "all");
    const measure = screen.getByLabelText("Measure") as HTMLSelectElement;
    expect(measure.value).toBe("total_revenue");
    const table = screen.getByRole("table", { name: "Year-to-date comp report: all stores" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["STORE", "2026", "2025", "CHANGE (%)"]);
    // 15 stores plus the total row.
    expect(within(table).getAllByRole("row")).toHaveLength(1 + 15 + 1);
    expect(screen.getAllByTestId("all-stores-total")[0]).toHaveTextContent("All stores (15)");
    await user.selectOptions(measure, "uv_tans");
    expect(screen.getByRole("table", { name: "Year-to-date comp report: all stores" })).toBeInTheDocument();
    // The month-to-date sheet carries four measures; one it lacks says so instead of showing zeros.
    expect(screen.getByText(/No store has this measure in the month-to-date report/)).toBeInTheDocument();
  });

  it("the report-date selector lists the dates received, loads the chosen date, and says what that date did not carry", async () => {
    const user = userEvent.setup();
    const loadDate = async (d: string) => ({ ok: true as const, sheets: { ytd: null, rolling: sheet("rolling", d, [2026, 2025], ["total_revenue"]), mtd: null } });
    render(<FinancialsView data={data()} loadDate={loadDate} />);
    const sel = screen.getByLabelText("Report date") as HTMLSelectElement;
    expect(within(sel).getAllByRole("option").map((o) => o.textContent)).toEqual(["Latest report", "Oct 31, 2026", "Oct 29, 2026"]);
    await user.selectOptions(screen.getByLabelText("Store", { exact: true }), "KS-LAW");
    await user.selectOptions(sel, "2026-10-29");
    expect(await screen.findByTestId("ytd-not-loaded")).toHaveTextContent("was not received for this report date");
    expect(screen.getByRole("table", { name: "Month-to-date comp report: Lawrence" })).toBeInTheDocument();
    expect(screen.getByText(/as of Oct 29, 2026/)).toBeInTheDocument();
    await user.selectOptions(sel, "");
    expect(screen.getByRole("table", { name: "Year-to-date comp report: Lawrence" })).toBeInTheDocument();
  });

  it("offers Comp Report and Sales Totals views only when Sales Totals can be loaded", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<FinancialsView data={data()} />);
    expect(screen.queryByRole("tab", { name: "Sales Totals" })).toBeNull();
    unmount();
    const loadSales = async () => ({ ok: true as const, dates: ["2026-11-02"], asOf: "2026-11-02", rows: [] });
    render(<FinancialsView data={data()} loadSales={loadSales} />);
    await user.click(screen.getByRole("tab", { name: "Sales Totals" }));
    expect(await screen.findByTestId("sales-totals-panel")).toBeInTheDocument();
    expect(screen.queryByLabelText("Brand")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Comp Report" }));
    expect(screen.getByLabelText("Brand")).toBeInTheDocument();
  });
});
