import ExcelJS from "exceljs";

/** Synthetic Comp Report (MTD vs 2024) workbook. Invented salons and figures only. */

const DIMENSION_HEADERS = [
  "Salon Number", "Store Name", "Ref: Owner", "Ref: UID", "District", "Region", "Company", "Ownership Group", "DMA",
  "Pricing Plan", "Comp Salon", "SPA Pieces", "SPA Install Date", "Quintile Group", "Revenue Rank", "Salon Age",
  "Avg Client Age", "Market Consolidation", "Nearest Competitor Distance", "Open Date",
] as const;

export const COMP_FIXTURE_MEASURES = [
  "OTC Revenue", "EFT Revenue", "Total Revenue", "UV Tans", "Sunless Tans", "Spa Sessions", "Unique Tanners", "Total Tans",
] as const;

export const COMP_FIXTURE_CURRENT_YEAR = 2026;
export const COMP_FIXTURE_BASIS_YEAR = 2024;

export interface CompFixtureSalon {
  salonNumber: string;
  storeName: string;
}

export const COMP_FIXTURE_SALONS: CompFixtureSalon[] = [
  { salonNumber: "0468", storeName: "Fixture Store Alpha" },
  { salonNumber: "1207", storeName: "Fixture Store Beta" },
  { salonNumber: "0031", storeName: "Fixture Store Gamma" },
];

/** Deterministic invented figures so tests can assert exactly. */
export function compFixtureValue(salonIndex: number, measureIndex: number, which: "current" | "basis"): number {
  const base = 10_000 + salonIndex * 1_000 + measureIndex * 10;
  return which === "current" ? base + 0.5 : base - 500 + 0.25;
}
export function compFixturePct(salonIndex: number, measureIndex: number): number {
  const table = [-0.0299, 0, 0.0412, -0.15, 0.0025, 0, 0.3333, -0.0001];
  return table[(salonIndex + measureIndex) % table.length];
}

export interface CompFixtureOptions {
  sheetName?: string;
  periodMarker?: string | null;
  salons?: CompFixtureSalon[];
  /** Put a manager-looking name in District/Region, as the real source does. */
  withManagerNames?: boolean;
  /** Write one formula cell with a cached value, and one hostile text cell, to prove they are read as data. */
  withHostileCells?: boolean;
  /** Add an extra sheet by name with these grid rows. */
  extraSheets?: { name: string; grid: (string | number | null)[][] }[];
}

export async function buildCompWorkbook(options: CompFixtureOptions = {}): Promise<Uint8Array> {
  const salons = options.salons ?? COMP_FIXTURE_SALONS;
  const sheetName = options.sheetName ?? "CompReport(MTD) vs 2024";
  const marker = options.periodMarker === undefined ? "MTD 08/30/2026" : options.periodMarker;
  const headerRow = 3;

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.getCell("A1").value = "Fixture Comparable Store Sales Extract";
  if (marker !== null) sheet.getCell("F1").value = marker;

  const headers: string[] = [...DIMENSION_HEADERS];
  COMP_FIXTURE_MEASURES.forEach((label) => {
    headers.push(`${COMP_FIXTURE_CURRENT_YEAR} ${label}`, `${COMP_FIXTURE_BASIS_YEAR} ${label}`, `TY vs. ${COMP_FIXTURE_BASIS_YEAR} % Change`);
  });
  headers.forEach((header, index) => {
    sheet.getRow(headerRow).getCell(index + 1).value = header;
  });

  salons.forEach((salon, salonIndex) => {
    const row = sheet.getRow(headerRow + 1 + salonIndex);
    row.getCell(1).value = salon.salonNumber; // text: keeps the zero padding
    row.getCell(2).value = salon.storeName;
    row.getCell(3).value = `OWN-${salonIndex}`;
    row.getCell(4).value = `UID-${salonIndex}`;
    if (options.withManagerNames) {
      row.getCell(5).value = "Fixture, Dana"; // invented
      row.getCell(6).value = "Fixture, Robin"; // invented
    }
    row.getCell(7).value = "JB and Associates";
    row.getCell(9).value = `Fixture DMA ${salonIndex}`;
    row.getCell(11).value = "Y";
    row.getCell(12).value = 2 + salonIndex;
    COMP_FIXTURE_MEASURES.forEach((_, measureIndex) => {
      const base = DIMENSION_HEADERS.length + measureIndex * 3;
      row.getCell(base + 1).value = compFixtureValue(salonIndex, measureIndex, "current");
      row.getCell(base + 2).value = compFixtureValue(salonIndex, measureIndex, "basis");
      row.getCell(base + 3).value = compFixturePct(salonIndex, measureIndex);
    });
    if (options.withHostileCells && salonIndex === 0) {
      // A formula with a cached result: the parser must read the cached value and never evaluate anything.
      row.getCell(DIMENSION_HEADERS.length + 1).value = { formula: 'HYPERLINK("http://example.invalid","x")', result: 777.5 } as ExcelJS.CellValue;
      row.getCell(8).value = '=cmd|" /C calc"!A0'; // text that would be a formula if exported to CSV
    }
  });

  for (const extra of options.extraSheets ?? []) {
    const other = workbook.addWorksheet(extra.name);
    extra.grid.forEach((cells, r) => cells.forEach((value, c) => {
      if (value !== null) other.getRow(r + 1).getCell(c + 1).value = value;
    }));
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/** Right sheet name, wrong contents: proves detection is structural, not by name. */
export async function buildDecoyWorkbook(sheetName = "CompReport(MTD) vs 2024"): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.getCell("A1").value = "Quarterly Widget Inventory";
  sheet.getCell("A3").value = "Widget";
  sheet.getCell("B3").value = "Bin";
  sheet.getCell("A4").value = "Sprocket";
  sheet.getCell("B4").value = "B-12";
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
