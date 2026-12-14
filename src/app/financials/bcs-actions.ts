"use server";

import { refresh } from "next/cache";
import { importBcsFile, loadBcsFigures, MAX_BCS_FILE_BYTES, viewerMayImportBcs, type BcsImportResult, type BcsLoad } from "@/lib/bcs/data.server";

/** The BCS figures for one through date (or the newest), read as the signed-in person. */
export async function loadBcsAction(date: string | null): Promise<BcsLoad> {
  if (date !== null && typeof date !== "string") return { ok: false };
  return loadBcsFigures(date);
}

/** Imports one or more BCS workbooks (form field "files"). Hub admins only; the database checks again. Refreshes the page after. */
export async function importBcsAction(form: FormData): Promise<BcsImportResult[]> {
  if (!(form instanceof FormData)) return [];
  if (!(await viewerMayImportBcs())) return [{ ok: false, file: "", message: "Only hub admins can import BCS reports." }];
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f).slice(0, 4);
  if (files.length === 0) return [{ ok: false, file: "", message: "Choose a BCS Daily Summary or BCS Consolidated workbook first." }];
  const results: BcsImportResult[] = [];
  for (const f of files) {
    if (f.size > MAX_BCS_FILE_BYTES) {
      results.push({ ok: false, file: f.name, message: "The file is larger than 3 MB, which a BCS report never is. Nothing was imported." });
      continue;
    }
    results.push(await importBcsFile(f.name, new Uint8Array(await f.arrayBuffer())));
  }
  if (results.some((r) => r.ok && r.status === "imported")) refresh();
  return results;
}
