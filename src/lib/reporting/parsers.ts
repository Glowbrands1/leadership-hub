/**
 * The hub's door into the vendored Ask Sunny parsers (src/lib/reporting/vendor/sunny@<sha>, see VENDORED.md there).
 * Pure functions: bytes in, parsed facts out. No database, no network, no logging. The webhook route (step 3) calls these
 * after it has checked the file's type and size, and turns the result into the payload of reporting.ingest_report.
 *
 * Only the three approved families (D2) are reachable. Bed Usage and Spa Wellness are deliberately not vendored.
 */
import { ReportParseError } from "./vendor/sunny@9879bcd/errors";
import { compSalesReportParser } from "./vendor/sunny@9879bcd/comp-sales/parser";
import { compSalesRollingParser } from "./vendor/sunny@9879bcd/comp-sales/rolling-parser";
import { compSalesYtdParser } from "./vendor/sunny@9879bcd/comp-sales/ytd-parser";
import { parseSalesTotals, type ParsedSalesTotalsReport } from "./vendor/sunny@9879bcd/sales-totals/parser";
import { parseSpaEngagement, type ParsedSpaEngagementReport } from "./vendor/sunny@9879bcd/spa-engagement/parser";
import { looksLikeHtmlReport, readHtmlReport } from "./vendor/sunny@9879bcd/html-report";
import { readWorkbook, type SheetView } from "./vendor/sunny@9879bcd/workbook";
import { validateParsedReport } from "./vendor/sunny@9879bcd/validation";
import type { ParsedReport } from "./vendor/sunny@9879bcd/types";

export type { ParsedReport, ParsedSalesTotalsReport, ParsedSpaEngagementReport };
export { ReportParseError };

/** One entry per Comp Report sheet; the caller names the sheet it wants because one file holds all three. */
export const COMP_PARSERS = [compSalesReportParser, compSalesRollingParser, compSalesYtdParser] as const;

export function compParserByKey(key: string) {
  return COMP_PARSERS.find((parser) => parser.key === key) ?? null;
}

/** Parses one sheet of a Comp Report workbook and validates the result. Throws ReportParseError. */
export async function parseCompReport(bytes: Uint8Array, parserKey: string): Promise<ParsedReport> {
  const parser = compParserByKey(parserKey);
  if (!parser) throw new ReportParseError("unsupported_workbook", "No Comp Report parser is registered under that key.");
  const workbook = await readWorkbook(bytes);
  const detection = parser.detect(workbook);
  if (!detection.supported) {
    throw new ReportParseError(detection.kind === "template_drift" ? "template_drift" : "unsupported_workbook", detection.reason, {
      details: detection.markersMissing,
    });
  }
  const report = parser.parse(workbook);
  const validation = validateParsedReport(report);
  if (!validation.ok) {
    // Problem codes only: messages are fixed text and carry no cell content.
    throw new ReportParseError("unsupported_workbook", "The parsed report failed validation.", {
      details: validation.problems.map((problem) => problem.code),
    });
  }
  return report;
}

/** Sales Totals arrives as HTML saved as .xls. The type is decided from the bytes, never the file name. */
export function parseSalesTotalsFile(bytes: Uint8Array): ParsedSalesTotalsReport {
  if (!looksLikeHtmlReport(bytes)) {
    throw new ReportParseError("unsupported_workbook", "Sales Totals must be the HTML report; this file is not.");
  }
  return parseSalesTotals(readHtmlReport(bytes));
}

/**
 * Spa Engagement for EVERY company in the workbook (decision from Paulyne: the hub takes all salons, from every company;
 * a salon is kept only if it is in reporting.salon_map, exactly as for the other reports).
 *
 * The vendored parser keeps one company per call (its default is the one authorised company, AUTHORIZED_COMPANY in
 * store-identity.ts) and accepts an explicit `company` option. So no vendored file is patched: this reads the Roster's
 * company column, calls the parser once per company, and merges the salon lists. A roster salon with a blank company is skipped
 * but COUNTED (skippedBlankCompany: it is reported, never silently dropped); a company with no salon in the summary
 * contributes nothing (the parser reports that as authorized_company_absent).
 */
export type SpaEngagementAllCompanies = ParsedSpaEngagementReport & { skippedBlankCompany: number };

export async function parseSpaEngagementFile(bytes: Uint8Array): Promise<SpaEngagementAllCompanies> {
  const workbook = await readWorkbook(bytes);
  const { companies, blank } = rosterCompanies(workbook.sheet("Roster"));
  if (companies.length === 0) {
    // No readable roster companies: let the vendored parser give its own precise refusal (template drift, missing sheet).
    return { ...parseSpaEngagement(workbook), skippedBlankCompany: blank };
  }
  let merged = null as ParsedSpaEngagementReport | null;
  for (const company of companies) {
    let one: ParsedSpaEngagementReport;
    try {
      one = parseSpaEngagement(workbook, { company });
    } catch (error) {
      if (error instanceof ReportParseError && error.code === "authorized_company_absent") continue;
      throw error;
    }
    merged = merged ? { ...merged, salons: [...merged.salons, ...one.salons] } : one;
  }
  if (!merged) throw new ReportParseError("authorized_company_absent", "No company in the roster has a salon in this report.");
  return { ...merged, skippedBlankCompany: blank };
}

/** Distinct company names on the Roster, and how many roster salons (name and number present) have NO company: those are skipped and counted. */
function rosterCompanies(sheet: SheetView | null): { companies: string[]; blank: number } {
  if (!sheet) return { companies: [], blank: 0 };
  const text = (row: number, column: number) => sheet.cell(row, column).text.replace(/\s+/g, " ").trim();
  for (let row = 1; row <= Math.min(6, sheet.rowCount); row += 1) {
    const headers = new Map<string, number>();
    for (let column = 1; column <= sheet.columnCount; column += 1) {
      const header = text(row, column).toLowerCase();
      if (header && !headers.has(header)) headers.set(header, column);
    }
    const company = headers.get("corp"); // the operating company ("Corp/Fran" is the franchise flag: a different column)
    if (headers.has("storelocation") && headers.has("salonnumber") && company) {
      const seen = new Set<string>();
      let blank = 0;
      const store = headers.get("storelocation")!, number = headers.get("salonnumber")!;
      for (let r = row + 1; r <= sheet.rowCount; r += 1) {
        const value = text(r, company);
        if (value) seen.add(value);
        else if (text(r, store) && text(r, number)) blank += 1;
      }
      return { companies: [...seen].slice(0, 100), blank };
    }
  }
  return { companies: [], blank: 0 };
}
