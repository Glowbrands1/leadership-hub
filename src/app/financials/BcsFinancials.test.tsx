import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { chainRevenue, STC_SALON_CODES } from "@/lib/figures/comp";
import type { BcsLoad } from "@/lib/bcs/data.server";
import { BCS_FIXTURE_DATES, bcsFixtureFacts } from "@/lib/bcs/fixture";
import type { BcsWindow } from "@/lib/bcs/metrics";
import { FinancialsView, type FinancialsData } from "./FinancialsView";

const bcs = (asOf: string = BCS_FIXTURE_DATES[0]): BcsLoad => ({ ok: true, dates: BCS_FIXTURE_DATES.map((d) => ({ asOf: d, windows: ["day", "ptd", "wtd", "ytd"] as BcsWindow[] })), asOf, facts: bcsFixtureFacts(asOf), synthetic: false });
const data = (over: Partial<FinancialsData> = {}): FinancialsData => ({
  stc: chainRevenue([], STC_SALON_CODES), synthetic: false, ytd: null, rolling: null, mtd: null, descriptors: {}, dates: [], descriptorsDate: null, bcs: bcs(), ...over,
});
const loadBcs = vi.fn(async (d: string | null) => bcs(d ?? undefined));
const loadSales = vi.fn(async () => ({ ok: true as const, dates: [], asOf: null, rows: [] }));

describe("Financials: Buff City Soap", () => {
  it("the BCS card shows year to date through the report date, all 7 stores, and 2025 pending", () => {
    render(<FinancialsView data={data()} loadBcs={loadBcs} />);
    const card = screen.getByRole("group", { name: "BCS YTD Revenue" });
    expect(within(card).queryByText("Not connected yet")).toBeNull();
    expect(card).toHaveTextContent("Year to date through Dec 12, 2026 · 2025: pending");
    expect(card).toHaveTextContent("All 7 stores");
    expect(within(card).getByTestId("bcs-ytd-change")).toHaveTextContent("2025 comparison pending");
  });

  it("Month to date shows Buff City Soap's period to date against 2025 (6 of 7 stores have both years)", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data({ months: [{ value: "2026-10-31", label: "October 2026" }] })} loadDate={async () => ({ ok: false })} loadBcs={loadBcs} />);
    await user.click(screen.getByRole("button", { name: "Month to date" }));
    const card = screen.getByRole("group", { name: "BCS PTD Revenue" });
    expect(card).toHaveTextContent("Period to date (from Nov 23, 2026) through Dec 12, 2026");
    expect(card).toHaveTextContent("6 of 7 stores (those with both years)");
    expect(within(card).getByTestId("bcs-ytd-change")).toHaveTextContent("vs 2025");
    // A month with no BCS import says so instead of showing another month's figure.
    await user.selectOptions(screen.getByLabelText("Revenue month"), "2026-10-31");
    expect(await within(screen.getByRole("group", { name: "BCS PTD Revenue" })).findByText("No BCS Daily Summary was imported for October 2026.")).toBeInTheDocument();
  });

  it("Comp Report: a store's year-to-date and period-to-date tables, 2025 pending where the report has none", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} loadBcs={loadBcs} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    expect(screen.queryByLabelText("Year")).toBeNull();
    await user.selectOptions(screen.getByLabelText("BCS store"), "0066");
    const ytd = screen.getByRole("table", { name: "Year-to-date comp report: 0066 Kearney" });
    const net = within(ytd).getByRole("row", { name: /Net Sales \(In-Store\)/ });
    expect(within(net).getAllByText("Pending")).toHaveLength(2);
    const ptd = screen.getByRole("table", { name: "Period-to-date comp report: 0066 Kearney" });
    expect(within(within(ptd).getByRole("row", { name: /Net Sales \(In-Store\)/ })).queryByText("Pending")).toBeNull();
    await user.selectOptions(screen.getByLabelText("BCS store"), "all");
    expect(screen.getByRole("table", { name: "Period-to-date comp report: all stores" })).toHaveTextContent("0309 Sioux Falls Dawley Farms");
    expect(screen.getAllByTestId("bcs-all-stores-total")[0]).toHaveTextContent("All stores (7)");
  });

  it("Sales Totals: day, week and period by store for the seven stores", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} loadBcs={loadBcs} loadSales={loadSales} />);
    await user.click(screen.getByRole("tab", { name: "Sales Totals" }));
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    expect(screen.getByTestId("bcs-sales-window")).toHaveTextContent("Data through Sat, Dec 12, 2026");
    const table = screen.getByRole("table", { name: "BCS sales by store" });
    expect(within(table).getAllByRole("row")).toHaveLength(8);
    await user.click(screen.getByRole("button", { name: "Period to Date" }));
    expect(screen.getByTestId("bcs-sales-window")).toHaveTextContent("Period to Date · Mon, Nov 23, 2026 through Sat, Dec 12, 2026");
    expect(within(screen.getByRole("row", { name: /0309/ })).getAllByText("Pending")).toHaveLength(2);
  });

  it("the card's month picker includes a month only Buff City Soap has; STC says no comp report for it", async () => {
    const user = userEvent.setup();
    const loadDate = vi.fn(async () => ({ ok: false as const }));
    render(<FinancialsView data={data({ months: [{ value: "2026-10-31", label: "October 2026" }] })} loadDate={loadDate} loadBcs={loadBcs} />);
    const picker = screen.getByLabelText("Revenue month");
    expect(within(picker).getByRole("option", { name: "December 2026" })).toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "November 2026" })).toBeInTheDocument();
    await user.selectOptions(picker, "2026-11-21");
    expect(loadDate).not.toHaveBeenCalled();
    expect(await screen.findByText("No comp report was received for November 2026.")).toBeInTheDocument();
    const card = screen.getByRole("group", { name: "BCS YTD Revenue" });
    expect(await within(card).findByText(/through Nov 21, 2026/)).toBeInTheDocument();
  });

  it("Comp Report and Sales Totals: a BCS month narrows the dates to that month", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data()} loadBcs={loadBcs} loadSales={loadSales} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    await user.selectOptions(screen.getByLabelText("BCS store"), "0066");
    const month = screen.getByLabelText("BCS month");
    expect(within(month).getAllByRole("option").map((o) => o.textContent)).toEqual(["Latest", "December 2026", "November 2026"]);
    await user.selectOptions(month, "2026-11");
    const through = screen.getByLabelText("Through date") as HTMLSelectElement;
    expect(within(through).getAllByRole("option")).toHaveLength(1);
    expect(through.value).toBe("2026-11-21");
    expect(loadBcs).toHaveBeenCalledWith("2026-11-21");

    await user.click(screen.getByRole("tab", { name: "Sales Totals" }));
    await user.selectOptions(screen.getByLabelText("BCS month"), "2026-11");
    expect((screen.getByLabelText("BCS sales date") as HTMLSelectElement).value).toBe("2026-11-21");
    expect(screen.getByTestId("bcs-sales-window")).toHaveTextContent("Data through");
  });

  it("offers Import only to people who may import", async () => {
    const user = userEvent.setup();
    const importBcs = vi.fn(async () => [{ ok: true as const, file: "BCS.xlsx", status: "imported" as const, asOf: "2026-12-12", sheets: ["YTD"], stores: 7, skipped: [] }]);
    const { unmount } = render(<FinancialsView data={data({ canImportBcs: false })} loadBcs={loadBcs} importBcs={importBcs} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    expect(screen.queryByTestId("bcs-import")).toBeNull();
    unmount();
    render(<FinancialsView data={data({ canImportBcs: true })} loadBcs={loadBcs} importBcs={importBcs} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    await user.upload(screen.getByLabelText("BCS report files"), new File(["x"], "BCS.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(importBcs).toHaveBeenCalledOnce();
  });

  it("without BCS figures, Buff City Soap still says Not connected yet (as before)", async () => {
    const user = userEvent.setup();
    render(<FinancialsView data={data({ bcs: null })} />);
    expect(screen.getByTestId("bcs-not-connected")).toHaveTextContent("Not connected yet");
    await user.selectOptions(screen.getByLabelText("Brand"), "bcs");
    expect(screen.getByTestId("bcs-comp-not-connected")).toBeInTheDocument();
  });
});
