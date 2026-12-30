import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { STC_SALONS, STC_SALON_CODES, chainRevenue, monthChoices } from "@/lib/figures/comp";
import type { CompRow } from "@/lib/reporting/view-model";
import { RevenueCards } from "./RevenueCards";

const rows = (sheet: string, end: string, cur: number, prior: number): CompRow[] =>
  STC_SALONS.flatMap((s) => [2026, 2025].map((y) => ({ salon_code: s.code, salon_name: s.name, company: "x", sheet, period_end: end, metric_code: "total_revenue", basis_year: y, value: y === 2026 ? cur : prior, received_at: "x" })));

describe("RevenueCards: year to date and month to date", () => {
  it("months come from the report dates: the newest date in each month, newest month first", () => {
    expect(monthChoices(["2026-10-31", "2026-10-29", "2026-09-30", "2026-09-13"])).toEqual([
      { value: "2026-10-31", label: "October 2026" },
      { value: "2026-09-30", label: "September 2026" },
    ]);
  });

  it("is year to date by default, switches to month to date, and loads a chosen month", async () => {
    const user = userEvent.setup();
    const stc = chainRevenue(rows("ytd", "2026-10-31", 1000, 900), STC_SALON_CODES);
    const mtd = chainRevenue(rows("rolling", "2026-10-31", 100, 80), STC_SALON_CODES, "mtd");
    const loadDate = async (d: string) => ({ ok: true as const, sheets: { ytd: null, rolling: { periodEnd: d, rows: rows("rolling", d, 50, 40) }, mtd: null } });
    render(<RevenueCards stc={stc} mtd={mtd} months={[{ value: "2026-10-31", label: "October 2026" }, { value: "2026-09-30", label: "September 2026" }]} loadDate={loadDate} />);
    expect(screen.getByRole("group", { name: "STC YTD Revenue" })).toHaveTextContent("$15,000");
    expect(screen.getByRole("group", { name: "STC YTD Revenue" })).toHaveTextContent("As of Oct 31");
    await user.click(screen.getByRole("button", { name: "Month to date" }));
    expect(screen.getByRole("group", { name: "STC MTD Revenue" })).toHaveTextContent("$1,500");
    expect(screen.getByRole("group", { name: "BCS MTD Revenue" })).toHaveTextContent("Not connected yet");
    await user.selectOptions(screen.getByLabelText("Revenue month"), "2026-09-30");
    expect(await screen.findByText(/Month to date through Sep 30, 2026/)).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "STC MTD Revenue" })).getByText(/\$750/)).toBeInTheDocument();
    // A month with no year-to-date report says so instead of showing another month's figure.
    await user.click(screen.getByRole("button", { name: "Year to date" }));
    expect(await screen.findByText(/No year-to-date comp report was received for Sep 30, 2026/)).toBeInTheDocument();
  });

  it("has no period controls when there is nothing to pick (as before)", () => {
    render(<RevenueCards stc={chainRevenue(rows("ytd", "2026-10-31", 1000, 900), STC_SALON_CODES)} />);
    expect(screen.queryByTestId("revenue-period")).toBeNull();
  });
});
