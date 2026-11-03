import type { CompRow, Rejection, SalesRow, SpaRow, StatusRow } from "./view-model";

/**
 * SYNTHETIC data for browser checks (REPORTING_DATA_SOURCE=fixture; refused on production). Invented salons, companies and figures:
 * nothing here is real. Two companies, one salon of a third company shown only as "not in mapping".
 */
const SALONS = [
  { code: "FX-ALP", name: "Fixture Alpha", company: "Fixture Holdings" },
  { code: "FX-BET", name: "Fixture Beta", company: "Fixture Holdings" },
  { code: "FX-GAM", name: "Fixture Gamma", company: "Fixture Holdings" },
  { code: "FX-DEL", name: "Fixture Delta", company: "Sample Partners" },
  { code: "FX-EPS", name: "Fixture Epsilon", company: "Sample Partners" },
  { code: "FX-ZET", name: "Fixture Zeta", company: "Sample Partners" },
];
const RECEIVED = "2026-11-02T13:05:00Z";

export const FIXTURE_STATUS: StatusRow[] = [
  { family: "bed_usage", label: "Bed Usage", enabled: false, last_success_at: null, as_of: null, rows_written: null, rejected_salons: null, skipped_blank_company: null, last_failure_reason: null, last_failure_at: null },
  { family: "comp_report", label: "Comp Report", enabled: true, last_success_at: RECEIVED, as_of: "2026-10-31", rows_written: 600, rejected_salons: 1, skipped_blank_company: null, last_failure_reason: null, last_failure_at: null },
  { family: "sales_totals", label: "Sales Totals", enabled: true, last_success_at: RECEIVED, as_of: "2026-11-01", rows_written: 80, rejected_salons: 2, skipped_blank_company: null, last_failure_reason: "unknown_metric", last_failure_at: "2026-10-30T13:00:00Z" },
  { family: "spa_engagement", label: "Spa Engagement", enabled: true, last_success_at: null, as_of: null, rows_written: null, rejected_salons: null, skipped_blank_company: null, last_failure_reason: null, last_failure_at: null },
  { family: "spa_wellness", label: "Spa Wellness", enabled: false, last_success_at: null, as_of: null, rows_written: null, rejected_salons: null, skipped_blank_company: null, last_failure_reason: null, last_failure_at: null },
];

export const FIXTURE_DATES = { comp_report: ["2026-10-31"], sales_totals: ["2026-11-01", "2026-10-31", "2026-10-30"], spa_engagement: [] as string[] };

export const FIXTURE_REJECTIONS: Record<string, Rejection[]> = {
  comp_report: [{ identifier: "9999", row_count: 40 }],
  sales_totals: [{ identifier: "Fixture Unmapped West", row_count: 12 }, { identifier: "Fixture Unmapped East", row_count: 12 }],
};

const MEASURES = ["total_revenue", "otc_revenue", "eft_revenue", "uv_tans", "sunless_tans", "spa_sessions", "unique_tanners", "total_tans"];
const isMoney = (m: string) => m.endsWith("revenue");

export function fixtureComp(): CompRow[] {
  const out: CompRow[] = [];
  SALONS.forEach((s, i) => {
    const push = (sheet: string, metric: string, year: number | null, value: number) =>
      out.push({ salon_code: s.code, salon_name: s.name, company: s.company, sheet, period_end: "2026-10-31", metric_code: metric, basis_year: year, value, received_at: RECEIVED });
    MEASURES.forEach((m, k) => {
      const base = (isMoney(m) ? 52_000 : 1_800) + i * 3_100 + k * 170;
      for (const sheet of ["mtd", "ytd"]) {
        const scale = sheet === "ytd" ? 9 : 1;
        push(sheet, m, 2026, base * scale);
        push(sheet, m, 2024, Math.round(base * scale * 0.94));
        push(sheet, `${m}_pct_change`, 2024, Number((0.0638 + (i - 2) * 0.021).toFixed(4)));
      }
    });
    for (const stem of ["total_revenue", "total_tans"]) {
      for (const w of [3, 6, 9, 12]) {
        const base = (stem === "total_revenue" ? 150_000 : 5_400) * (w / 3) + i * 4_000;
        push("rolling", `${stem}_last_${w}m_current`, null, base);
        push("rolling", `${stem}_last_${w}m_prior`, null, Math.round(base * 0.95));
        push("rolling", `${stem}_last_${w}m_pct_change`, null, 0.0526);
      }
    }
  });
  return out;
}

export function fixtureSales(date: string): SalesRow[] {
  const out: SalesRow[] = [];
  const day = Number(date.slice(-2));
  const measures = ["grand_total", "ppta", "tans", "efts", "new_customers", "sunless_sessions"];
  SALONS.forEach((s, i) => {
    measures.forEach((m, k) => {
      for (const win of ["daily", "mtd"]) {
        const unit = m === "grand_total" ? 1_650 : m === "ppta" ? 9.4 : 38;
        const value = (unit + i * 40 + k) * (win === "mtd" ? day : 1);
        out.push({ salon_code: s.code, salon_name: s.name, company: s.company, group_code: null, salon_count: null, report_date: date, win, metric_code: m, value, received_at: RECEIVED });
      }
    });
  });
  for (const [group, count] of [["all_salons", 12], ["stc_consolidated", 5], ["stc_franchisees", 7]] as const) {
    measures.forEach((m) => out.push({ salon_code: null, salon_name: null, company: null, group_code: group, salon_count: count, report_date: date, win: "mtd", metric_code: m, value: m === "ppta" ? 9.1 : 120, received_at: RECEIVED }));
  }
  return out;
}

export const fixtureSpa = (): SpaRow[] => [];

/** Synthetic Sales Totals rows for Home, keyed by REAL Salon Details codes of five of the 15 Sun Tan City salons (figures invented). */
export function fixtureHomeSales(): SalesRow[] {
  const codes = ["MO-WOR", "NE-GI", "NE-KEA", "KS-LAW", "KS-OP"];
  return codes.flatMap((code, i) =>
    [["grand_total", 41_000 + i * 3_900], ["tans", 1_150 + i * 90]].map(([metric, value]) => ({
      salon_code: code, salon_name: code, company: "Fixture Holdings", group_code: null, salon_count: null, report_date: "2026-11-01",
      win: "mtd", metric_code: metric as string, value: value as number, received_at: RECEIVED,
    })),
  );
}
