import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { EMPTY_CELL, normalizeCellText, isoDate, readWorkbook, type CellValue, type SheetView, type WorkbookView } from "@/lib/reporting/vendor/sunny@9879bcd/workbook";

/**
 * Reads a BCS workbook's cell values. First with ExcelJS's full loader (the one the Comp Report uses); when that fails, with its
 * STREAMING reader. The BCS Daily Summary carries a logo drawing the full loader cannot read ("Cannot read properties of undefined
 * (reading 'anchors')"); the streaming reader reads only cells, shared strings and number formats (for dates), never drawings,
 * images or comments. (The streaming reader in turn cannot read a workbook that stores its sheets before its index, which is why
 * it is the fallback, not the first try.) Formula cells give their cached result either way.
 *
 * These workbooks link their sheets with absolute paths ("/xl/worksheets/sheet1.xml"), which the streaming reader does not
 * match to the sheet names, so the names are matched here from the same relationship list.
 */
export async function readBcsWorkbook(bytes: Uint8Array): Promise<WorkbookView> {
  try {
    return await readWorkbook(bytes);
  } catch {
    return readStreaming(bytes);
  }
}
type Raw = ExcelJS.CellValue | undefined;

function toCell(raw: Raw): CellValue {
  if (raw === null || raw === undefined || raw === "") return EMPTY_CELL;
  if (typeof raw === "number") return Number.isFinite(raw) ? { kind: "number", text: String(raw), number: raw, date: null } : { kind: "error", text: String(raw), number: null, date: null };
  if (typeof raw === "boolean") return { kind: "boolean", text: raw ? "TRUE" : "FALSE", number: null, date: null };
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? EMPTY_CELL : { kind: "date", text: isoDate(raw), number: null, date: raw };
  if (typeof raw === "string") {
    const t = normalizeCellText(raw);
    return t ? { kind: "text", text: t, number: null, date: null } : EMPTY_CELL;
  }
  if (typeof raw === "object") {
    // A formula (or shared formula): its cached result; none is an absent figure, never a zero.
    if ("formula" in raw || "sharedFormula" in raw) return toCell((raw as { result?: Raw }).result);
    if ("richText" in raw) return toCell((raw as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join(""));
    if ("error" in raw) return { kind: "error", text: String((raw as ExcelJS.CellErrorValue).error), number: null, date: null };
    if ("text" in raw) return toCell(String((raw as { text: unknown }).text ?? ""));
  }
  return EMPTY_CELL;
}

class GridSheet implements SheetView {
  constructor(
    readonly name: string,
    private readonly rows: Map<number, CellValue[]>,
    readonly rowCount: number,
    readonly columnCount: number,
  ) {}
  cell(row: number, column: number): CellValue {
    return this.rows.get(row)?.[column] ?? EMPTY_CELL;
  }
}

/** At most this many rows and columns are kept per sheet (the reports have about 150 rows and 400 columns). */
const MAX_ROWS = 5000;
const MAX_COLUMNS = 600;

export async function readStreaming(bytes: Uint8Array): Promise<WorkbookView> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(Buffer.from(bytes)), {
    worksheets: "emit",
    sharedStrings: "cache",
    styles: "cache",
    hyperlinks: "ignore",
    entries: "ignore",
  });
  const sheets: { id: number; rows: Map<number, CellValue[]>; rowCount: number; columnCount: number }[] = [];
  for await (const ws of reader) {
    const rows = new Map<number, CellValue[]>();
    let rowCount = 0;
    let columnCount = 0;
    for await (const row of ws as unknown as AsyncIterable<ExcelJS.Row>) {
      if (row.number > MAX_ROWS) continue;
      const values = (row.values as Raw[]) ?? [];
      const cells: CellValue[] = [];
      for (let c = 1; c < Math.min(values.length, MAX_COLUMNS + 1); c++) {
        const v = toCell(values[c]);
        if (v.kind !== "empty") {
          cells[c] = v;
          columnCount = Math.max(columnCount, c);
        }
      }
      if (cells.length) {
        rows.set(row.number, cells);
        rowCount = Math.max(rowCount, row.number);
      }
    }
    sheets.push({ id: Number((ws as unknown as { id: number | string }).id), rows, rowCount, columnCount });
  }
  const r = reader as unknown as { workbookRels?: { Id: string; Target: string }[]; model?: { sheets?: { name: string; rId: string }[] } };
  const nameOf = (id: number): string => {
    const rel = (r.workbookRels ?? []).find((x) => x.Target.replace(/^\/?(xl\/)?/, "") === `worksheets/sheet${id}.xml`);
    return (rel && r.model?.sheets?.find((s) => s.rId === rel.Id)?.name) || `Sheet${id}`;
  };
  // Workbook order (the order the names are listed in), not file order.
  const order = new Map((r.model?.sheets ?? []).map((s, i) => [s.name, i]));
  const views = sheets.map((s) => new GridSheet(nameOf(s.id), s.rows, s.rowCount, s.columnCount)).sort((a, b) => (order.get(a.name) ?? 999) - (order.get(b.name) ?? 999));
  return {
    sheetNames: views.map((v) => v.name),
    sheet: (name: string) => views.find((v) => v.name === name) ?? null,
  };
}
