// YTD and rolling Comp Report sheets: synthetic workbooks, exact values, drift behaviour.
import { describe, expect, it } from "vitest";
import { COMP_PARSERS, ReportParseError, parseCompReport } from "./parsers";
import {
  ROLLING_FIXTURE_HEADERS, YTD_FIXTURE_HEADERS, buildRollingWorkbook, buildYtdWorkbook, sheetFixtureValue,
} from "./__fixtures__/comp-ytd-rolling-workbooks";

const [, ROLLING, YTD] = COMP_PARSERS;

describe("Comp Report YTD sheet (synthetic)", () => {
  it("reads every YTD column for every salon with exact values and the right basis years", async () => {
    const report = await parseCompReport(await buildYtdWorkbook(), YTD.key);
    expect(report.period.grain).toBe("ytd");
    expect(report.period.periodEnd).toMatch(/^2026-/);
    expect(report.salons.map((s) => s.salonNumber)).toEqual(["0468", "1207", "0033"]);
    const fact = (n: string, code: string, year: number) => report.facts.find((f) => f.salonNumber === n && f.metricCode === code && f.basisYear === year)?.value;
    expect(fact("0468", "total_revenue", 2026)).toBe(sheetFixtureValue(0, "YTD 2026 Total Revenue"));
    expect(fact("1207", "total_revenue", 2025)).toBe(sheetFixtureValue(1, "YTD 2025 Total Revenue"));
    expect(fact("0033", "sunless_tans", 2026)).toBe(sheetFixtureValue(2, "2026 Sunless Sessions"));
    expect(fact("0468", "eft_revenue_pct_change", 2025)).toBe(sheetFixtureValue(0, "EFT Revenue % Change"));
    expect(report.facts).toHaveLength(3 * YTD_FIXTURE_HEADERS.length);
  });

  it("refuses a YTD sheet with no period marker", async () => {
    await expect(parseCompReport(await buildYtdWorkbook({ marker: null }), YTD.key)).rejects.toBeInstanceOf(ReportParseError);
  });

  it("is not claimed by the MTD or rolling parsers", async () => {
    const bytes = await buildYtdWorkbook();
    await expect(parseCompReport(bytes, COMP_PARSERS[0].key)).rejects.toBeInstanceOf(ReportParseError);
    await expect(parseCompReport(bytes, ROLLING.key)).rejects.toBeInstanceOf(ReportParseError);
  });
});

describe("Comp Report rolling-window sheet (synthetic)", () => {
  it("reads the 3/6/9/12 month windows for revenue and tans with exact values", async () => {
    const report = await parseCompReport(await buildRollingWorkbook(), ROLLING.key);
    expect(report.period.grain).toBe("mtd");
    const fact = (n: string, code: string) => report.facts.find((f) => f.salonNumber === n && f.metricCode === code);
    expect(fact("0468", "total_revenue_last_3m_current")?.value).toBe(sheetFixtureValue(0, "Current Yr Last 3 mos. Revenue"));
    expect(fact("1207", "total_tans_last_12m_prior")?.value).toBe(sheetFixtureValue(1, "Prior Yr Last 12 mos. Total Tans"));
    expect(fact("0033", "total_revenue_last_9m_pct_change")?.value).toBe(sheetFixtureValue(2, "Last 9 Months % Change"));
    expect(report.facts.filter((f) => f.salonNumber === "0468").length).toBe(ROLLING_FIXTURE_HEADERS.length);
  });

  it("refuses a rolling sheet with no period marker", async () => {
    await expect(parseCompReport(await buildRollingWorkbook({ marker: null }), ROLLING.key)).rejects.toBeInstanceOf(ReportParseError);
  });
});
