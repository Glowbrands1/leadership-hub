import ExcelJS from "exceljs";
import { buildCompWorkbook } from "./comp-workbook";

/** Synthetic Comp Report YTD and rolling-window sheets, and a combined workbook holding all three sheets. Invented only. */

const DIMENSION_HEADERS = [
  "Salon Number", "Store Name", "Ref: Owner", "Ref: UID", "District", "Region", "Company", "Ownership Group", "DMA",
  "Pricing Plan", "Comp Salon", "SPA Pieces", "SPA Install Date", "Quintile Group", "Revenue Rank", "Salon Age",
  "Avg Client Age", "Market Consolidation", "Nearest Competitor Distance", "Open Date",
] as const;

export const YTD_FIXTURE_HEADERS = [
  "YTD 2026 Total Revenue", "YTD 2025 Total Revenue", "TY vs. 2025 % Change",
  "2026 UV Tans", "2025 UV Tans", "UV Tans % Change",
  "2026 Sunless Sessions", "2025 Sunless Sessions", "Sunless Sessions % Change",
  "2026 Spa Sessions", "2025 Spa Sessions", "Spa Sessions % Change",
  "2026 Unique Tanners", "2025 Unique Tanners", "Unique Tanners % Change",
  "2026 Total Tans", "2025 Total Tans", "Total Tans % Change",
  "2026 OTC Revenue", "2025 OTC Revenue", "OTC Revenue % Change",
  "2026 EFT Revenue", "2025 EFT Revenue", "EFT Revenue % Change",
] as const;

export const ROLLING_FIXTURE_HEADERS = [
  "Current Yr Last 3 mos. Revenue", "Prior Yr Last 3 mos. Revenue", "Last 3 Months % Change",
  "Current Yr Last 6 mos. Revenue", "Prior Yr Last 6 mos. Revenue", "Last 6 Months % Change",
  "Current Yr Last 9 mos. Revenue", "Prior Yr Last 9 mos. Revenue", "Last 9 Months % Change",
  "Current Yr Last 12 Months Revenue", "Prior Yr Last 12 Months Revenue", "Last 12 Months % Change",
  "Current Yr Last 3 mos. Total Tans", "Prior Yr Last 3 mos. Total Tans", "Last 3 mo. Total Tans % Change",
  "Current Yr Last 6 mos. Total Tans", "Prior Yr Last 6 mos. Total Tans", "Last 6 mo. Total Tans % Change",
  "Current Yr Last 9 mos. Total Tans", "Prior Yr Last 9 mos. Total Tans", "Last 9 mo. Total Tans % Change",
  "Current Yr Last 12 mos. Total Tans", "Prior Yr Last 12 mos. Total Tans", "Last 12 mo. Total Tans % Change",
] as const;

export const SHEET_FIXTURE_SALONS = [
  { salonNumber: "0468", storeName: "Fixture Store Alpha" },
  { salonNumber: "1207", storeName: "Fixture Store Beta" },
  { salonNumber: "0033", storeName: "Fixture Store Gamma" },
] as const;

/** Deterministic invented figure for (salon, header). */
export function sheetFixtureValue(salonIndex: number, header: string): number {
  if (/%/.test(header)) return Number(((((salonIndex + header.length) % 7) - 3) / 20).toFixed(4));
  const scale = /revenue/i.test(header) ? 25_000 : 900;
  return Math.round(scale * (1 + (header.length % 5) / 4)) + salonIndex * 311;
}

function writeSheet(workbook: ExcelJS.Workbook, name: string, marker: string | null, headers: readonly string[]) {
  const sheet = workbook.addWorksheet(name);
  const headerRow = 8;
  sheet.getCell("A1").value = "Fixture Comparable Store Sales Extract";
  if (marker !== null) sheet.getCell("F1").value = marker;
  sheet.getCell("F3").value = "Filtered Totals >>>";
  sheet.getCell("F4").value = "Filtered Averages >>>";
  [...DIMENSION_HEADERS, ...headers].forEach((header, i) => { sheet.getRow(headerRow).getCell(i + 1).value = header; });
  SHEET_FIXTURE_SALONS.forEach((salon, salonIndex) => {
    const row = sheet.getRow(headerRow + 1 + salonIndex);
    row.getCell(1).value = salon.salonNumber;
    row.getCell(2).value = salon.storeName;
    row.getCell(7).value = "JB and Associates";
    row.getCell(9).value = `Fixture DMA ${salonIndex}`;
    headers.forEach((header, i) => { row.getCell(DIMENSION_HEADERS.length + 1 + i).value = sheetFixtureValue(salonIndex, header); });
  });
}

async function toBytes(workbook: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

export async function buildYtdWorkbook(options: { marker?: string | null } = {}): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  writeSheet(workbook, "CompReport(YTD)", options.marker === undefined ? "YTD 07 2026" : options.marker, YTD_FIXTURE_HEADERS);
  return toBytes(workbook);
}

export async function buildRollingWorkbook(options: { marker?: string | null } = {}): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  writeSheet(workbook, "CompReport(MTD)", options.marker === undefined ? "MTD 08/30/2026" : options.marker, ROLLING_FIXTURE_HEADERS);
  return toBytes(workbook);
}

/** One workbook holding all three Comp Report sheets, as Ask Sunny's real file does (month-to-date vs 2024, rolling, year to date). */
export async function buildCombinedWorkbook(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildCompWorkbook()) as unknown as ArrayBuffer);
  writeSheet(workbook, "CompReport(MTD)", "MTD 08/30/2026", ROLLING_FIXTURE_HEADERS);
  writeSheet(workbook, "CompReport(YTD)", "YTD 07 2026", YTD_FIXTURE_HEADERS);
  return toBytes(workbook);
}
