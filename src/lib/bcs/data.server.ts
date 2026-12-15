import "server-only";

import { cookies } from "next/headers";
import { viewerMayReadFigures } from "@/lib/figures/data.server";
import { reportingFixtureMode } from "@/lib/reporting/show";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { BCS_FIXTURE_DATES, bcsFixtureFacts } from "./fixture";
import { BCS_STORES, type BcsFact, type BcsWindow } from "./metrics";
import { bcsHomeMtd, type BcsHomeMtd, type BcsMtdRow } from "./figures";
import { prepareBcsFile } from "./prepare";

/**
 * Buff City Soap figures for Financials (and the BCS card on Home), read through public.bcs_figures_* AS THE SIGNED-IN PERSON:
 * the database returns rows only to reporting viewers and hub admins (the same rule as Sun Tan City's Comp Report), and only
 * hub admins may import. Never a service key. Migration: supabase/migrations/20270101120000_bcs_figures.sql.
 */
export interface BcsDate {
  asOf: string;
  windows: BcsWindow[];
}
export type BcsLoad = { ok: true; dates: BcsDate[]; asOf: string | null; facts: BcsFact[]; synthetic: boolean } | { ok: false };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The figures of one through date (the newest when none is given), with every through date imported. */
export async function loadBcsFigures(date: string | null = null): Promise<BcsLoad> {
  try {
    if ((date !== null && !ISO.test(date)) || !(await viewerMayReadFigures())) return { ok: false };
    if (reportingFixtureMode(process.env)) {
      const dates = BCS_FIXTURE_DATES.map((d) => ({ asOf: d, windows: ["day", "ptd", "wtd", "ytd"] as BcsWindow[] }));
      const asOf = date && (BCS_FIXTURE_DATES as readonly string[]).includes(date) ? date : BCS_FIXTURE_DATES[0];
      return { ok: true, dates, asOf, facts: bcsFixtureFacts(asOf), synthetic: true };
    }
    const config = supabaseConfig(process.env);
    if (!config) return { ok: false };
    const supabase = await createRequestClient(config);
    const list = await supabase.rpc("bcs_figures_dates");
    if (list.error || !Array.isArray(list.data)) return { ok: false };
    const dates = (list.data as { as_of: string; windows: BcsWindow[] }[]).map((d) => ({ asOf: d.as_of, windows: d.windows ?? [] }));
    const asOf = date && dates.some((d) => d.asOf === date) ? date : (dates[0]?.asOf ?? null);
    if (!asOf) return { ok: true, dates, asOf: null, facts: [], synthetic: false };
    const read = await supabase.rpc("bcs_figures_read", { p_as_of: asOf });
    if (read.error || !Array.isArray(read.data)) return { ok: false };
    const facts = (read.data as Record<string, unknown>[]).map((r) => ({
      window: r.window as BcsWindow,
      source: r.source as BcsFact["source"],
      period_start: (r.period_start as string | null) ?? null,
      period_end: r.period_end as string,
      prior_start: (r.prior_start as string | null) ?? null,
      prior_end: (r.prior_end as string | null) ?? null,
      store_number: r.store_number as string,
      metric_code: r.metric_code as string,
      current_value: num(r.current_value),
      prior_value: num(r.prior_value),
      pct_change: num(r.pct_change),
    }));
    return { ok: true, dates, asOf, facts, synthetic: false };
  } catch {
    return { ok: false };
  }
}

/**
 * Home's Buff City Soap month-to-date sales (reporting viewers and hub admins only; the database checks again). BCS reports have no
 * calendar month window, but every store's day is imported, so this reads each day from the 1st through the newest day on file
 * (bcs_figures_read, which picks the summary row before the daily_data row) and adds them up per store. Null when not allowed or none.
 */
export async function loadBcsMonthToDate(): Promise<BcsHomeMtd | null> {
  try {
    if (!(await viewerMayReadFigures())) return null;
    if (reportingFixtureMode(process.env)) {
      const asOf = BCS_FIXTURE_DATES[0];
      const rows: BcsMtdRow[] = BCS_STORES.map((st, i) => ({ as_of: asOf, month_start: `${asOf.slice(0, 8)}01`, store_number: st.number, metric_code: "net_sales_instore", value: (1_000 + i * 150) * Number(asOf.slice(8)), days: Number(asOf.slice(8)) }));
      return bcsHomeMtd(rows, true);
    }
    const config = supabaseConfig(process.env);
    if (!config) return null;
    const supabase = await createRequestClient(config);
    const list = await supabase.rpc("bcs_figures_dates");
    if (list.error || !Array.isArray(list.data)) return null;
    const dayDates = (list.data as { as_of: string; windows: string[] | null }[]).filter((d) => ISO.test(d.as_of) && (d.windows ?? []).includes("day")).map((d) => d.as_of);
    const asOf = dayDates.sort().at(-1);
    if (!asOf) return null;
    const monthStart = `${asOf.slice(0, 8)}01`;
    const days = dayDates.filter((d) => d >= monthStart && d <= asOf);
    const reads = await Promise.all(days.map((d) => supabase.rpc("bcs_figures_read", { p_as_of: d })));
    const totals = new Map<string, { value: number; days: number }>();
    for (const read of reads) {
      if (read.error || !Array.isArray(read.data)) return null;
      for (const r of read.data as Record<string, unknown>[]) {
        if (r.window !== "day" || r.metric_code !== "net_sales_instore") continue;
        const v = num(r.current_value);
        if (v === null) continue;
        const t = totals.get(r.store_number as string) ?? { value: 0, days: 0 };
        totals.set(r.store_number as string, { value: t.value + v, days: t.days + 1 });
      }
    }
    const rows: BcsMtdRow[] = [...totals].map(([store, t]) => ({ as_of: asOf, month_start: monthStart, store_number: store, metric_code: "net_sales_instore", value: t.value, days: t.days }));
    return bcsHomeMtd(rows);
  } catch {
    return null;
  }
}

/** Whether to offer Import (hub admins). The database checks again on every import. Fixture mode: everyone but the "manager" viewer. */
export async function viewerMayImportBcs(): Promise<boolean> {
  try {
    if (reportingFixtureMode(process.env)) return (await cookies()).get("fixture-viewer")?.value !== "manager";
    const config = supabaseConfig(process.env);
    if (!config) return false;
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("hub_my_roles");
    return !error && Array.isArray(data) && (data as string[]).includes("hub_admin");
  } catch {
    return false;
  }
}

/** One file's outcome, in words a person can act on. */
export type BcsImportResult =
  | { ok: true; file: string; status: "imported" | "duplicate"; asOf: string; sheets: string[]; stores: number; skipped: string[] }
  | { ok: false; file: string; message: string };

export { MAX_BCS_FILE_BYTES } from "./prepare";

export async function importBcsFile(name: string, bytes: Uint8Array): Promise<BcsImportResult> {
  // The same checks and parsing as the nightly upload (POST /api/reporting/bcs-intake): src/lib/bcs/prepare.ts.
  const prep = await prepareBcsFile(name, bytes);
  if (!prep.ok) return { ok: false, file: prep.file, message: prep.message };
  const { file, parsed: p, sheets, stores, sha256 } = prep;
  if (reportingFixtureMode(process.env)) return { ok: true, file, status: "imported", asOf: p.asOf, sheets, stores, skipped: p.skipped };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, file, message: "The database is not available here. Nothing was imported." };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("bcs_figures_import", { p_file_name: file, p_sha256: sha256, p_as_of: p.asOf, p_skipped: p.skipped, p_facts: p.facts });
  if (error) {
    const message = error.code === "42501" ? "Only hub admins can import BCS reports." : error.code === "22023" ? `The report was refused: ${error.message}` : "The report could not be saved just now. Nothing was imported; try again in a minute.";
    return { ok: false, file, message };
  }
  const status = (data as { status?: string } | null)?.status === "duplicate" ? "duplicate" : "imported";
  return { ok: true, file, status, asOf: p.asOf, sheets, stores, skipped: p.skipped };
}
