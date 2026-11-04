"use server";

import { loadCompForDate, type DateSheets } from "@/lib/figures/data.server";

/** One report date's comp sheets, read as the signed-in person (the database decides who gets rows; anyone else gets nothing). */
export async function loadCompDateAction(date: string): Promise<{ ok: true; sheets: DateSheets } | { ok: false }> {
  if (typeof date !== "string") return { ok: false };
  return loadCompForDate(date);
}
