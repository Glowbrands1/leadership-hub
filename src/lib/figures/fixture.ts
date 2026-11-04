import type { CompRow, SalesRow } from "@/lib/reporting/view-model";
import { MEASURE_ORDER, STC_SALONS, type Descriptors } from "./comp";
import type { SheetData } from "./data.server";

/**
 * SYNTHETIC comp rows for browser checks (REPORTING_DATA_SOURCE=fixture; refused on a production deployment). The numbers are invented and
 * follow no real store: they only exercise the pages. One store (NE-OP) has no prior-year Total Revenue on purpose, so the chain total's
 * "stores that carry both years" rule is visible.
 */
const RECEIVED = "2026-11-02T13:05:00Z";
const isMoney = (m: string) => m.endsWith("revenue");

function value(code: string, i: number, year: number, yearsBack: number): number {
  const base = isMoney(code) ? 90_000 + i * 13_000 : 1_400 + i * 170;
  const scale = code === "total_revenue" ? 1 : code === "otc_revenue" ? 0.55 : code === "eft_revenue" ? 0.45 : code === "total_tans" ? 1 : 0.4;
  return Math.round(base * scale * (1 - yearsBack * 0.06) + (year % 7));
}

function build(sheet: "ytd" | "rolling" | "mtd", periodEnd: string, years: [number, number], measures: readonly string[]): SheetData {
  const rows: CompRow[] = [];
  STC_SALONS.forEach((s, i) => {
    const push = (metric: string, basis: number, v: number) =>
      rows.push({ salon_code: s.code, salon_name: s.name, company: "Sun Tan City", sheet, period_end: periodEnd, metric_code: metric, basis_year: basis, value: v, received_at: RECEIVED });
    for (const m of measures) {
      const cur = value(m, i, years[0], 0);
      const prior = value(m, i, years[1], years[0] - years[1]);
      push(m, years[0], cur);
      if (!(sheet === "ytd" && m === "total_revenue" && s.code === "NE-OP")) {
        push(m, years[1], prior);
        push(`${m}_pct_change`, years[1], Math.round(((cur - prior) / prior) * 10_000) / 10_000);
      }
    }
  });
  return { periodEnd, rows };
}

export function fixtureSheets(): { ytd: SheetData; rolling: SheetData; mtd: SheetData } {
  return {
    ytd: build("ytd", "2026-10-31", [2026, 2025], MEASURE_ORDER),
    rolling: build("rolling", "2026-10-31", [2026, 2025], ["eft_revenue", "total_revenue", "total_tans", "unique_tanners"]),
    mtd: build("mtd", "2026-09-17", [2026, 2024], MEASURE_ORDER),
  };
}

export function fixtureDescriptors(): Record<string, Descriptors> {
  return Object.fromEntries(STC_SALONS.map((s, i) => [s.code, { rank: i + 1, quintile: String(Math.floor(i / 3) + 1) }]));
}

/** The report dates the synthetic data carries (newest first). */
export const FIXTURE_DATES = ["2026-10-31", "2026-09-17"] as const;

export const FIXTURE_SALES_DATES = ["2026-11-02", "2026-11-01"] as const;
/** SYNTHETIC Sales Totals rows for the 15 STC stores plus the three chain summary rows (invented numbers). */
export function fixtureSales(date: string): SalesRow[] {
  const out: SalesRow[] = [];
  const day = Number(date.slice(-2));
  const measures = ["grand_total", "ppta", "tans", "efts", "new_customers", "sunless_sessions"];
  STC_SALONS.forEach((s, i) => {
    measures.forEach((m, k) => {
      for (const win of ["daily", "mtd"]) {
        const unit = m === "grand_total" ? 600 : m === "ppta" ? 1.4 : 12;
        out.push({ salon_code: s.code, salon_name: s.name, company: "Sun Tan City", group_code: null, salon_count: null, report_date: date, win, metric_code: m, value: (unit + i * 14 + k) * (win === "mtd" ? day : 1), received_at: RECEIVED });
      }
    });
  });
  for (const [g, n] of [["all_salons", 249], ["stc_consolidated", 98], ["stc_franchisees", 151]] as const) {
    for (const m of measures) for (const win of ["daily", "mtd"]) out.push({ salon_code: null, salon_name: null, company: null, group_code: g, salon_count: n, report_date: date, win, metric_code: m, value: (m === "ppta" ? 1.6 : m === "grand_total" ? 700 : 20) * (win === "mtd" ? day : 1), received_at: RECEIVED });
  }
  return out;
}
