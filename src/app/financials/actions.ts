"use server";

import { loadCompForDate, loadSalesTotals, type DateSheets, type SalesLoad } from "@/lib/figures/data.server";

/** One report date's comp sheets, read as the signed-in person (the database decides who gets rows; anyone else gets nothing). */
export async function loadCompDateAction(date: string): Promise<{ ok: true; sheets: DateSheets } | { ok: false }> {
  if (typeof date !== "string") return { ok: false };
  return loadCompForDate(date);
}

/** The Sales Totals report for one date (or the newest), read as the signed-in person. */
export async function loadSalesAction(date: string | null): Promise<SalesLoad> {
  if (date !== null && typeof date !== "string") return { ok: false };
  return loadSalesTotals(date);
}
