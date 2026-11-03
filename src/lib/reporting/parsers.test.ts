// Tests for the vendored parsers through the hub's wrapper. Synthetic workbooks only (see __fixtures__/README.md).
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  COMP_PARSERS, ReportParseError, parseCompReport, parseSalesTotalsFile, parseSpaEngagementFile,
} from "./parsers";
import { buildCompWorkbook, buildDecoyWorkbook, compFixtureValue, compFixturePct, COMP_FIXTURE_MEASURES } from "./__fixtures__/comp-workbook";
import { salesFixtureBytes } from "./__fixtures__/sales-totals-html";
import { buildSpaWorkbook, expectedSpaRanks, SPA_FIXTURE_SALONS } from "./__fixtures__/spa-workbook";

describe("parser registry", () => {
  it("exposes the three Comp Report sheet parsers and nothing for Bed Usage or Spa Wellness", () => {
    expect(COMP_PARSERS).toHaveLength(3);
    expect(new Set(COMP_PARSERS.map((p) => p.key)).size).toBe(3);
  });
});

describe("Comp Report (synthetic)", () => {
  it("reads the MTD sheet: period, zero-padded salon numbers as text, exact values", async () => {
    const key = COMP_PARSERS[0].key;
    const report = await parseCompReport(await buildCompWorkbook(), key);
    expect(report.period.periodEnd).toBe("2026-08-30");
    expect(report.period.grain).toBe("mtd");
    expect(report.salons.map((s) => s.salonNumber)).toEqual(["0468", "1207", "0031"]);
    const find = (n: string, code: string, year: number | null) =>
      report.facts.find((f) => f.salonNumber === n && f.metricCode === code && f.basisYear === year);
    expect(find("0468", "otc_revenue", 2026)?.value).toBe(compFixtureValue(0, 0, "current"));
    expect(find("0468", "otc_revenue", 2024)?.value).toBe(compFixtureValue(0, 0, "basis"));
    expect(find("1207", "total_tans_pct_change", 2024)?.value).toBe(compFixturePct(1, COMP_FIXTURE_MEASURES.indexOf("Total Tans")));
    expect(report.facts.length).toBe(3 * COMP_FIXTURE_MEASURES.length * 3);
  });

  it("is structural: right sheet name with wrong contents is refused", async () => {
    await expect(parseCompReport(await buildDecoyWorkbook(), COMP_PARSERS[0].key)).rejects.toBeInstanceOf(ReportParseError);
  });

  it("refuses a missing period marker and an unknown parser key", async () => {
    await expect(parseCompReport(await buildCompWorkbook({ periodMarker: null }), COMP_PARSERS[0].key)).rejects.toBeInstanceOf(ReportParseError);
    await expect(parseCompReport(await buildCompWorkbook(), "nope")).rejects.toBeInstanceOf(ReportParseError);
  });

  it("the YTD and rolling parsers do not claim an MTD-only workbook", async () => {
    const bytes = await buildCompWorkbook();
    await expect(parseCompReport(bytes, COMP_PARSERS[1].key)).rejects.toBeInstanceOf(ReportParseError);
    await expect(parseCompReport(bytes, COMP_PARSERS[2].key)).rejects.toBeInstanceOf(ReportParseError);
  });

  it("refuses bytes that are not a workbook", async () => {
    await expect(parseCompReport(new Uint8Array([1, 2, 3, 4]), COMP_PARSERS[0].key)).rejects.toBeInstanceOf(ReportParseError);
  });

  it("reads a formula cell's cached value without evaluating it, and keeps hostile text as inert data", async () => {
    const report = await parseCompReport(await buildCompWorkbook({ withHostileCells: true }), COMP_PARSERS[0].key);
    const f = report.facts.find((x) => x.salonNumber === "0468" && x.metricCode === "otc_revenue" && x.basisYear === 2026);
    expect(f?.value).toBe(777.5);
    const attr = report.salonPeriodAttributes.find((a) => a.salonNumber === "0468");
    expect(attr?.ownershipGroup === null || typeof attr?.ownershipGroup === "string").toBe(true);
  });

  it("surfaces the manager-name fields as descriptive attributes only (the hub must not store them: D7)", async () => {
    const report = await parseCompReport(await buildCompWorkbook({ withManagerNames: true }), COMP_PARSERS[0].key);
    const attr = report.salonPeriodAttributes.find((a) => a.salonNumber === "0468");
    expect(attr?.districtLabel).toBe("Fixture, Dana");
    expect(attr?.regionLabel).toBe("Fixture, Robin");
    // The ingest function's descriptor allow-list has no district/region key; see reporting_test.sql.
  });
});

describe("Sales Totals (synthetic HTML)", () => {
  it("reads summary and salon rows, both windows, exact figures", () => {
    const report = parseSalesTotalsFile(salesFixtureBytes());
    expect(report.reportDate).toBe("2026-09-02");
    expect(report.summaryRows.map((r) => r.scopeLabel)).toEqual(["All Salons", "STC Consolidated", "STC Franchisees"]);
    expect(report.salonRows.map((r) => r.scopeLabel)).toEqual(["Fixture Alpha", "Fixture Beta", "Fixture Gamma"]);
    const alpha = report.salonRows[0];
    const at = (code: string, window: string) => alpha.values.find((v) => v.metricCode === code && v.window === window)?.value;
    expect(at("grand_total", "daily")).toBe(700.11);
    expect(at("grand_total", "mtd")).toBe(1500.22);
    expect(at("tans", "mtd")).toBe(171);
    expect(alpha.company).toBe("STC Franchisees");
    expect(report.summaryRows[0].salonCount).toBe(12);
  });

  it("ignores script content in the page and refuses a file that is not the HTML report", () => {
    const report = parseSalesTotalsFile(salesFixtureBytes({ scriptBody: "alert(1); document.write('<td>$999</td>')" }));
    expect(report.salonRows).toHaveLength(3);
    expect(() => parseSalesTotalsFile(new TextEncoder().encode("PK\u0003\u0004 not html"))).toThrow(ReportParseError);
  });

  it("refuses a report with no date heading", () => {
    expect(() => parseSalesTotalsFile(salesFixtureBytes({ omitDateHeading: true }))).toThrow(ReportParseError);
  });
});

describe("Spa Engagement (synthetic)", () => {
  it("reads the salons of EVERY company in the roster (the hub takes all companies; the salon map decides what is kept)", async () => {
    const report = await parseSpaEngagementFile(await buildSpaWorkbook());
    const names = report.salons.map((s) => s.storeName).sort();
    expect(names).toEqual(["Fixture Aurora", "Fixture Brook", "Fixture Calder", "Fixture Dunmore", "Fixture Eastmoor"]);
    expect(new Set(report.salons.map((s) => s.company))).toEqual(new Set(["JB and Associates", "Fixture Other Co"]));
    expect(report.period.periodEnd).toBe("2026-09-01");
    const aurora = report.salons.find((s) => s.storeName === "Fixture Aurora");
    expect(aurora?.salonNumber).toBe("0307");
    expect(aurora?.spaSessions).toBe(32);
    const dunmore = report.salons.find((s) => s.storeName === "Fixture Dunmore");
    expect(dunmore?.salonNumber).toBe("0101");
    expect(dunmore?.spaBeds).toBe(2);
    expect(report.rankPopulation).toBe(expectedSpaRanks(SPA_FIXTURE_SALONS).length);
  });

  it("a company in the roster with no salon in the summary is skipped, not fatal", async () => {
    const only = SPA_FIXTURE_SALONS.filter((s) => s.company === "JB and Associates");
    const report = await parseSpaEngagementFile(await buildSpaWorkbook({ salons: only }));
    expect(report.salons).toHaveLength(3);
  });

  it("counts roster salons with no company instead of dropping them silently", async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildSpaWorkbook()) as unknown as ArrayBuffer);
    const roster = workbook.getWorksheet("Roster")!;
    roster.getRow(2).getCell(8).value = null; // Fixture Aurora loses its company
    roster.getRow(3).getCell(8).value = "";   // and Fixture Brook
    const bytes = new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
    const report = await parseSpaEngagementFile(bytes);
    expect(report.skippedBlankCompany).toBe(2);
    expect(report.salons.map((s) => s.storeName)).not.toContain("Fixture Aurora");
    expect((await parseSpaEngagementFile(await buildSpaWorkbook())).skippedBlankCompany).toBe(0);
  });

  it("refuses a workbook without the Roster sheet (no salon numbers = nothing can be mapped)", async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildSpaWorkbook()) as unknown as ArrayBuffer);
    workbook.removeWorksheet(workbook.getWorksheet("Roster")!.id);
    const bytes = new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
    await expect(parseSpaEngagementFile(bytes)).rejects.toBeInstanceOf(ReportParseError);
  });
});
