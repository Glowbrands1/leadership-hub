import { createHash } from "node:crypto";
import { inspectXlsxArchive } from "@/lib/reporting/inbound/zip-guard";
import { parseBcsWorkbook, type BcsParsed } from "./parse";
import { readBcsWorkbook } from "./workbook";

/**
 * THE ONE PLACE A BCS WORKBOOK IS CHECKED AND READ, before anything reaches the database. Used by both ways figures arrive:
 * the hub admin's Import on Financials (importBcsFile, src/lib/bcs/data.server.ts) and the nightly report build's upload
 * (POST /api/reporting/bcs-intake, src/lib/bcs/intake.ts). In order: .xlsx name, not empty, at most 3 MB, the zip / macro
 * guard, the workbook reader, then the BCS parser (which keeps only the seven stores). Pure apart from reading the bytes.
 */

/** Each upload is at most this size (the real reports are well under 1 MB; the Server Action itself refuses more than 4 MB). */
export const MAX_BCS_FILE_BYTES = 3 * 1024 * 1024;

export type BcsPrepared =
  | { ok: true; file: string; parsed: BcsParsed; sha256: string; sheets: string[]; stores: number }
  | { ok: false; file: string; reason: "not_xlsx" | "empty" | "too_large" | "unreadable" | "macro" | "parser"; message: string };

export async function prepareBcsFile(name: string, bytes: Uint8Array): Promise<BcsPrepared> {
  const file = name.slice(0, 200);
  if (!/\.xlsx$/i.test(file)) return { ok: false, file, reason: "not_xlsx", message: "Only .xlsx workbooks can be imported (the BCS Daily Summary or BCS Consolidated)." };
  if (bytes.byteLength === 0) return { ok: false, file, reason: "empty", message: "The file is empty." };
  if (bytes.byteLength > MAX_BCS_FILE_BYTES) return { ok: false, file, reason: "too_large", message: "The file is larger than 3 MB, which a BCS report never is. Nothing was imported." };
  const guard = inspectXlsxArchive(bytes);
  if (!guard.ok) {
    return guard.reason === "macro_content"
      ? { ok: false, file, reason: "macro", message: "The file contains macros. Save it as a plain .xlsx and try again." }
      : { ok: false, file, reason: "unreadable", message: "The file could not be read as an Excel workbook." };
  }
  let result;
  try {
    result = parseBcsWorkbook(await readBcsWorkbook(bytes));
  } catch {
    return { ok: false, file, reason: "unreadable", message: "The file could not be read as an Excel workbook." };
  }
  if (!result.ok) return { ok: false, file, reason: "parser", message: result.reason };
  const parsed = result.parsed;
  return {
    ok: true,
    file,
    parsed,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sheets: parsed.sheets.map((s) => s.name),
    stores: Math.max(...parsed.sheets.map((s) => s.stores)),
  };
}
