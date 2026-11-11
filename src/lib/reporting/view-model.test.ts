import { describe, expect, it } from "vitest";
import { reportingFixtureMode, reportingShow } from "./show";
import { FIXTURE_DATES, fixtureComp, fixtureSales } from "./fixture-data";
import { compStems, compTable, companiesOf, daysOld, formatValue, salesTable, spaTable, type SpaRow } from "./view-model";

describe("switches", () => {
  it("Reporting is off unless REPORTING_SHOW is exactly 'on'", () => {
    expect(reportingShow({})).toBe(false);
    for (const v of ["off", "ON", "true", "1", "", "on "]) expect(reportingShow({ REPORTING_SHOW: v })).toBe(false);
    expect(reportingShow({ REPORTING_SHOW: "on" })).toBe(true);
  });
  it("fixture mode is synthetic-only and refused on production", () => {
    expect(reportingFixtureMode({ REPORTING_DATA_SOURCE: "fixture" })).toBe(true);
    expect(reportingFixtureMode({ REPORTING_DATA_SOURCE: "fixture", VERCEL_ENV: "preview" })).toBe(true);
    expect(reportingFixtureMode({ REPORTING_DATA_SOURCE: "fixture", VERCEL_ENV: "production" })).toBe(false);
    expect(reportingFixtureMode({})).toBe(false);
    expect(reportingFixtureMode({ REPORTING_DATA_SOURCE: "supabase" })).toBe(false);
  });
});

describe("formatting", () => {
  it("formats by unit; percents are fractions; missing is a dash", () => {
    expect(formatValue(1234.5, "currency")).toBe("$1,234.50");
    expect(formatValue(1234.4, "count")).toBe("1,234");
    expect(formatValue(0.0412, "percent")).toBe("4.1%");
    expect(formatValue(-0.15, "percent")).toBe("-15.0%");
    expect(formatValue(2.345, "ratio")).toBe("2.35");
    expect(formatValue(3, "rank")).toBe("3");
    expect(formatValue(null, "count")).toBe("—");
    expect(formatValue(Number.NaN, "currency")).toBe("—");
    expect(formatValue(0, "currency")).toBe("$0.00");
  });
  it("counts days between ISO dates", () => {
    expect(daysOld("2026-10-30", "2026-11-02")).toBe(3);
    expect(daysOld("2026-11-02", "2026-11-02")).toBe(0);
  });
});

describe("Sales Totals table", () => {
  const rows = fixtureSales("2026-11-01");
  it("lays out six measures x previous day and MTD, one row per salon, sorted, with company", () => {
    const t = salesTable(rows, null);
    expect(t.columns).toHaveLength(12);
    expect(t.columns[0]).toMatchObject({ label: "Grand Total", sub: "Previous Day", unit: "currency" });
    expect(t.rows.map((r) => r.name)).toEqual(["Fixture Alpha", "Fixture Beta", "Fixture Delta", "Fixture Epsilon", "Fixture Gamma", "Fixture Zeta"]);
    expect(t.rows[0].cells.every((c) => typeof c === "number")).toBe(true);
    expect(t.companies).toEqual(["Fixture Holdings", "Sample Partners"]);
  });
  it("filters by company without touching the summary averages", () => {
    const t = salesTable(rows, "Sample Partners");
    expect(t.rows.map((r) => r.company)).toEqual(["Sample Partners", "Sample Partners", "Sample Partners"]);
    expect(t.summary.map((s) => s.label)).toEqual(["All Salons", "STC Consolidated", "STC Franchisees"]);
    expect(t.summary[0].salonCount).toBe(12);
  });
  it("an unknown company gives no rows, not an error", () => {
    expect(salesTable(rows, "Nobody Inc").rows).toEqual([]);
  });
});

describe("Comp Report table", () => {
  const rows = fixtureComp();
  it("offers only measures present on the sheet, rolling uses revenue and tans only", () => {
    expect(compStems("mtd", rows)).toHaveLength(8);
    expect(compStems("rolling", rows)).toEqual(["total_revenue", "total_tans"]);
    expect(compStems("mtd", [])).toEqual([]);
  });
  it("MTD: this year, comparison year, % change versus that year", () => {
    const t = compTable(rows, "mtd", "total_revenue", null);
    expect(t.columns.map((c) => c.label)).toEqual(["2026", "2024", "% change vs 2024"]);
    expect(t.columns.map((c) => c.unit)).toEqual(["currency", "currency", "percent"]);
    expect(t.rows).toHaveLength(6);
    expect(t.rows[0].cells.every((c) => c !== null)).toBe(true);
  });
  it("rolling: four windows x this year / prior year / % change", () => {
    const t = compTable(rows, "rolling", "total_tans", "Fixture Holdings");
    expect(t.columns).toHaveLength(12);
    expect(t.columns[0]).toMatchObject({ label: "Last 3 months", sub: "This year" });
    expect(t.rows).toHaveLength(3);
  });
  it("keeps sheets apart (YTD figures never leak into MTD)", () => {
    const mtd = compTable(rows, "mtd", "total_revenue", null).rows[0].cells[0]!;
    const ytd = compTable(rows, "ytd", "total_revenue", null).rows[0].cells[0]!;
    expect(ytd).toBe(mtd * 9);
  });
});

describe("Spa table", () => {
  const spa: SpaRow[] = [
    { salon_code: "FX-1", salon_name: "Fixture One", company: "A Co", report_date: "2026-11-01", metric_code: "spa_sessions", value: 32, received_at: "x" },
    { salon_code: "FX-1", salon_name: "Fixture One", company: "A Co", report_date: "2026-11-01", metric_code: "unique_spa_tanner_pct", value: 0.25, received_at: "x" },
    { salon_code: "FX-1", salon_name: "Fixture One", company: "A Co", report_date: "2026-11-01", metric_code: "rank_unique_spa_tanner_pct", value: 2, received_at: "x" },
    { salon_code: "FX-2", salon_name: "Fixture Two", company: "B Co", report_date: "2026-11-01", metric_code: "spa_sessions", value: 9, received_at: "x" },
  ];
  it("has all eight measures and three ranks as columns, missing cells stay null", () => {
    const t = spaTable(spa, null);
    expect(t.columns).toHaveLength(11);
    expect(t.rows[0].cells.filter((c) => c !== null)).toHaveLength(3);
    expect(t.rows[1].cells.filter((c) => c !== null)).toHaveLength(1);
    expect(companiesOf(spa)).toEqual(["A Co", "B Co"]);
    expect(spaTable(spa, "B Co").rows.map((r) => r.name)).toEqual(["Fixture Two"]);
  });
  it("fixture dates exist for comp and sales, none for spa (to show the no-data state)", () => {
    expect(FIXTURE_DATES.spa_engagement).toEqual([]);
    expect(FIXTURE_DATES.sales_totals[0]).toBe("2026-11-01");
  });
});

import { homeFigures } from "./view-model";
import { fixtureHomeSales } from "./fixture-data";
import { COMPANY_LOCATIONS } from "@/lib/data/company-locations";

describe("Home figures", () => {
  it("keys month-to-date revenue and tans by Home location id, only for locations the report placed", () => {
    const home = homeFigures(fixtureHomeSales(), COMPANY_LOCATIONS, true)!;
    expect(Object.keys(home.byLocation).sort()).toEqual(["stc-0306", "stc-0307", "stc-0309", "stc-0468", "stc-0476"]);
    expect(home.byLocation["stc-0468"]).toEqual({ revenue: 41_000 + 3 * 3_900, tans: 1_150 + 3 * 90 });
    expect(home.asOf).toBe("2026-11-01");
    expect(home.synthetic).toBe(true);
    expect(home.byLocation["bcs-kearney"]).toBeUndefined(); // Buff City has no Salon Details code yet
  });
  it("ignores previous-day rows, summary averages, other metrics and salons Home does not list", () => {
    const rows = [
      { salon_code: "KS-LAW", salon_name: "x", company: null, group_code: null, salon_count: null, report_date: "2026-11-01", win: "daily", metric_code: "grand_total", value: 1, received_at: "a" },
      { salon_code: null, salon_name: null, company: null, group_code: "all_salons", salon_count: 12, report_date: "2026-11-01", win: "mtd", metric_code: "grand_total", value: 2, received_at: "a" },
      { salon_code: "KS-LAW", salon_name: "x", company: null, group_condition: null, group_code: null, salon_count: null, report_date: "2026-11-01", win: "mtd", metric_code: "ppta", value: 3, received_at: "a" },
      { salon_code: "ZZ-NOPE", salon_name: "x", company: null, group_code: null, salon_count: null, report_date: "2026-11-01", win: "mtd", metric_code: "grand_total", value: 4, received_at: "a" },
    ] as never[];
    expect(homeFigures(rows, COMPANY_LOCATIONS)).toBeNull();
  });
  it("is null when there are no rows (Home stays exactly as it is today)", () => {
    expect(homeFigures([], COMPANY_LOCATIONS)).toBeNull();
  });
});

import { compSheetsPresent, pickCompSheet } from "./view-model";
describe("Comp sheet default", () => {
  const all = fixtureComp();
  const only = (sheet: string) => all.filter((r) => r.sheet === sheet);
  it("keeps the asked-for sheet when it has data", () => {
    expect(pickCompSheet(all, "ytd")).toBe("ytd");
    expect(pickCompSheet(all, null)).toBe("mtd");
  });
  it("falls back to the first sheet with data when the newest date has no MTD (e.g. only rolling + YTD)", () => {
    const rows = all.filter((r) => r.sheet !== "mtd");
    expect(compSheetsPresent(rows)).toEqual(["ytd", "rolling"]);
    expect(pickCompSheet(rows, null)).toBe("ytd");
    expect(pickCompSheet(rows, "mtd")).toBe("ytd");
  });
  it("a date with a single sheet opens on it; no data at all stays on MTD", () => {
    expect(pickCompSheet(only("ytd"), null)).toBe("ytd");
    expect(pickCompSheet([], null)).toBe("mtd");
  });
});
