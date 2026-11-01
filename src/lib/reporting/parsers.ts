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
import { readWorkbook } from "./vendor/sunny@9879bcd/workbook";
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

export async function parseSpaEngagementFile(bytes: Uint8Array): Promise<ParsedSpaEngagementReport> {
  return parseSpaEngagement(await readWorkbook(bytes));
}
