import ExcelJS from "exceljs";

/**
 * Builds a SYNTHETIC workbook in the BCS Daily Summary / Consolidated layout (header text and positions as in the real reports,
 * invented numbers), for tests. `extraStore` adds a store that is not one of the seven. `prefix` names the summary sheets as the
 * nightly BCS_Finished_Report does ("DailySummary Daily", "DailySummary PTD", ...).
 */
const STORES = ["NE Bellevue", "NE Kearney", "MO Lees Summit", "SD Sioux Falls", "NE Omaha Dodge", "NE Grand Island", "SD Dawley farms"];
const NUMBERS: Record<string, string> = { "NE Bellevue": "0067", "NE Kearney": "0066", "MO Lees Summit": "0219", "SD Sioux Falls": "0225", "NE Omaha Dodge": "0264", "NE Grand Island": "0236", "SD Dawley farms": "0309", "NE Elsewhere": "0999" };
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function summary(wb: ExcelJS.Workbook, name: string, kind: "day" | "ptd" | "ytd", stores: string[]) {
  const ws = wb.addWorksheet(name);
  if (kind === "day") {
    ws.getCell("B1").value = "Date TY:"; ws.getCell("C1").value = d("2026-12-12");
    ws.getCell("B2").value = "Date LY:"; ws.getCell("C2").value = d("2025-12-13");
  } else if (kind === "ptd") {
    ws.getCell("B1").value = "PTD Starting TY:"; ws.getCell("C1").value = d("2026-11-23");
    ws.getCell("B2").value = "Through"; ws.getCell("C2").value = d("2026-12-12");
    ws.getCell("B3").value = "PTD Starting LY:"; ws.getCell("C3").value = d("2025-11-24");
    ws.getCell("B4").value = "Through"; ws.getCell("C4").value = d("2025-12-13");
  } else {
    ws.getCell("B1").value = "YTD TY through:"; ws.getCell("C1").value = d("2026-12-12");
    ws.getCell("B2").value = "YTD LY through:"; ws.getCell("C2").value = d("2025-12-13");
    ws.getCell("B3").value = "* YTD TY starts 12/29/2025";
    ws.getCell("B4").value = "* YTD LY starts 12/30/2024";
  }
  // Group row 23, header row 24 (columns M..AH as in the report), store rows from 25.
  const groups: [string, string][] = [["M", "Net Sales"], ["S", "Labor"], ["W", "# of Transactions"], ["AC", "Total $ per Transaction"]];
  for (const [c, t] of groups) ws.getCell(`${c}23`).value = t;
  const heads: [string, string | number][] = [
    ["B", "Location"], ["L", "Location"], ["M", "In-Store"], ["N", "SFS"], ["O", "BOPIS"], ["P", "Total"], ["Q", 2025], ["R", "In-Store % Var"],
    ["S", 2026], ["T", 2025], ["U", "% Var"], ["V", "Labor %"], ["W", "In-Store"], ["Z", "Total"], ["AA", 2025], ["AB", "In-Store % Var"],
    ["AC", "In-Store"], ["AF", "Total"], ["AG", 2025], ["AH", "In-Store % Var"],
  ];
  for (const [c, t] of heads) ws.getCell(`${c}24`).value = t;
  // A totals block above the header, as in the report (never read as a store).
  ws.getCell("M4").value = "Net Sales"; ws.getCell("M5").value = "In-Store"; ws.getCell("B6").value = "Comp Locations Total"; ws.getCell("M6").value = 99999;
  stores.forEach((s, i) => {
    const r = 25 + i;
    const net = (kind === "day" ? 100 : kind === "ptd" ? 1000 : 10000) * (i + 1);
    ws.getCell(`B${r}`).value = s; ws.getCell(`L${r}`).value = s === "SD Dawley farms" ? "SD Dawley Farms" : s;
    ws.getCell(`M${r}`).value = net; ws.getCell(`N${r}`).value = kind === "ytd" ? "No SFS feed" : 0; ws.getCell(`P${r}`).value = { formula: `M${r}+N${r}`, result: net };
    const prior = kind === "ytd" ? "No 2025 data" : net * 0.9;
    ws.getCell(`Q${r}`).value = prior; ws.getCell(`R${r}`).value = kind === "ytd" ? "No 2025 data" : 0.1111;
    ws.getCell(`S${r}`).value = net * 0.15; ws.getCell(`T${r}`).value = kind === "ytd" ? "No 2025 data" : net * 0.14; ws.getCell(`V${r}`).value = 0.15;
    ws.getCell(`W${r}`).value = net / 50; ws.getCell(`AC${r}`).value = 50;
  });
}

export async function bcsTestWorkbook(opts: { extraStore?: boolean; dailyData?: boolean; summaries?: boolean; prefix?: string } = {}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Overview").getCell("A1").value = "BCS report pack (synthetic)";
  const stores = opts.extraStore ? [...STORES, "NE Elsewhere"] : STORES;
  if (opts.summaries !== false) {
    const pre = opts.prefix ?? "";
    summary(wb, `${pre}Daily`, "day", stores);
    summary(wb, `${pre}PTD`, "ptd", stores);
    summary(wb, `${pre}YTD`, "ytd", stores);
    // A KPI sheet whose name also ends in "Daily": not the Daily Summary layout, so it is not read.
    wb.addWorksheet("DailyKPI BCS KPI Daily").getCell("B1").value = "Daily Report 12/12/2026";
  }
  if (opts.dailyData) {
    const ws = wb.addWorksheet("Daily Data");
    ws.addRow(["date", "fiscal_period", "store", "store_name", "ss_net_sales", "ss_orders", "lab_wage", "aov_instore"]);
    for (const day of ["2026-12-11", "2026-12-12"]) stores.forEach((s, i) => ws.addRow([day, "2026 P12", NUMBERS[s], s, 100 * (i + 1) + (day.endsWith("11") ? 7 : 0), 2 * (i + 1), 15 * (i + 1), 50]));
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
