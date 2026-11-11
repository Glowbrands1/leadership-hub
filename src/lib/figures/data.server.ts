import "server-only";

import { cookies } from "next/headers";
import { reportingFixtureMode } from "@/lib/reporting/show";
import type { CompRow, CompSheet, SalesRow } from "@/lib/reporting/view-model";
import { loadSalonDataset } from "@/lib/salon/data.server";
import { GATE_COOKIE, salonAccess } from "@/lib/salon/gate.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { STC_SALON_CODES, type Descriptors } from "./comp";
import { FIXTURE_DATES, FIXTURE_SALES_DATES, fixtureDescriptors, fixtureSales, fixtureSheets } from "./fixture";

/**
 * Real Sun Tan City comp figures for Home and Financials, read through the public.reporting_read_* functions AS THE SIGNED-IN PERSON. The
 * database decides who gets rows (hub_admin, or reporting_viewer); a person without the right gets none, and the pages then show nothing.
 * This is deliberately NOT tied to REPORTING_SHOW (that switch only hides the Reporting tab).
 */
export interface SheetData {
  periodEnd: string;
  rows: CompRow[];
}
export type FiguresData =
  | { state: "hidden" }
  | { state: "unavailable" }
  | { state: "ready"; synthetic: boolean; ytd: SheetData | null; rolling: SheetData | null; mtd: SheetData | null; descriptors: Record<string, Descriptors>; /** Every comp report date received, newest first. */ dates: string[]; /** The report date the rank and quintile belong to (NOT the year-to-date date). */ descriptorsDate: string | null };

const SHEETS: CompSheet[] = ["ytd", "rolling", "mtd"];
/** How many older report dates are searched for a sheet the newest date does not carry (the vs-2024 MTD sheet stops earlier). */
const MAX_OLDER_DATES = 14;

/** hub_admin or reporting_viewer. Anything unclear is "no". (The database enforces; this only decides whether to show the figures at all.) */
export async function viewerMayReadFigures(): Promise<boolean> {
  if (reportingFixtureMode(process.env)) return (await cookies()).get("fixture-viewer")?.value !== "manager";
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) && (data as string[]).some((r) => r === "hub_admin" || r === "reporting_viewer");
}

const onlyStc = (rows: CompRow[]) => rows.filter((r) => STC_SALON_CODES.includes(r.salon_code));

export interface FigureOptions {
  /** Which sheets are needed (default all). Home needs only the two that feed its cards, so it never searches older dates for the vs-2024 sheet. */
  sheets?: CompSheet[];
  /** Whether the rank/quintile descriptors are needed (default yes; Home does not show them). */
  descriptors?: boolean;
}

export async function loadFigures(opts: FigureOptions = {}): Promise<FiguresData> {
  const wanted = opts.sheets ?? SHEETS;
  const withDescriptors = opts.descriptors ?? true;
  try {
    if (!(await viewerMayReadFigures())) return { state: "hidden" };
    if (reportingFixtureMode(process.env)) {
      const s = fixtureSheets();
      return { state: "ready", synthetic: true, ytd: s.ytd, rolling: s.rolling, mtd: s.mtd, descriptors: fixtureDescriptors(), dates: [...FIXTURE_DATES], descriptorsDate: "2026-09-13" };
    }
    const config = supabaseConfig(process.env);
    if (!config) return { state: "unavailable" };
    const supabase = await createRequestClient(config);
    const dates = await supabase.rpc("reporting_read_report_dates", { p_family: "comp_report" });
    if (dates.error || !Array.isArray(dates.data)) return { state: "unavailable" };
    // Newest first (as_of is an ISO date, so a string sort is a date sort).
    const asOf = (dates.data as { as_of: string }[]).map((d) => d.as_of).sort().reverse();
    const found: Partial<Record<CompSheet, SheetData>> = {};
    let descriptorsDate: string | null = null;

    const readDate = async (date: string): Promise<CompRow[] | null> => {
      const read = await supabase.rpc("reporting_read_comp", { p_period_end: date });
      return read.error || !Array.isArray(read.data) ? null : onlyStc(read.data as CompRow[]);
    };
    const absorb = (date: string, rows: CompRow[]) => {
      for (const sheet of wanted) {
        if (found[sheet]) continue;
        const mine = rows.filter((r) => r.sheet === sheet);
        if (mine.length) {
          found[sheet] = { periodEnd: date, rows: mine };
          if (sheet === "rolling" && descriptorsDate === null) descriptorsDate = date;
        }
      }
    };
    const readDescriptors = async (date: string): Promise<Record<string, Descriptors>> => {
      const out: Record<string, Descriptors> = {};
      const d = await supabase.rpc("reporting_read_comp_descriptors", { p_period_end: date });
      if (!d.error && Array.isArray(d.data)) {
        for (const row of d.data as { salon_code: string; descriptors: Record<string, unknown> | null }[]) {
          const rank = Number(row.descriptors?.revenue_rank);
          const q = row.descriptors?.quintile_group;
          out[row.salon_code] = { rank: Number.isFinite(rank) ? rank : null, quintile: q === undefined || q === null ? null : String(q) };
        }
      }
      return out;
    };

    // The newest report date almost always carries the sheets that matter: read it alone first.
    const newest = asOf[0];
    if (newest) {
      const rows = await readDate(newest);
      if (!rows) return { state: "unavailable" };
      absorb(newest, rows);
    }
    // Older dates are searched only for a sheet still missing (the vs-2024 sheet stops earlier), and all at once rather than one after another.
    // The descriptors (rank, quintile) are read at the same time as that search.
    const older = wanted.every((s) => found[s]) ? [] : asOf.slice(1, 1 + MAX_OLDER_DATES);
    const descriptorGuess = withDescriptors ? (descriptorsDate ?? newest ?? null) : null;
    const [olderRows, earlyDescriptors] = await Promise.all([Promise.all(older.map(readDate)), descriptorGuess ? readDescriptors(descriptorGuess) : Promise.resolve(null)]);
    if (olderRows.some((r) => r === null)) return { state: "unavailable" };
    older.forEach((date, i) => absorb(date, olderRows[i]!));

    let descriptors: Record<string, Descriptors> = {};
    let dateForDescriptors: string | null = null;
    if (withDescriptors) {
      dateForDescriptors = descriptorsDate ?? found.ytd?.periodEnd ?? null;
      // The guess is right whenever the rolling sheet is on the newest date (the normal case); otherwise read the right date.
      descriptors = dateForDescriptors === descriptorGuess && earlyDescriptors ? earlyDescriptors : dateForDescriptors ? await readDescriptors(dateForDescriptors) : {};
    }
    return { state: "ready", synthetic: false, ytd: found.ytd ?? null, rolling: found.rolling ?? null, mtd: found.mtd ?? null, descriptors, dates: asOf, descriptorsDate: Object.keys(descriptors).length ? dateForDescriptors : null };
  } catch {
    return { state: "unavailable" };
  }
}

/**
 * Lease end dates by Salon Details code, for the Home lease flag. Only when the person may read Salon Details (the same password check and
 * database role the Salon Details page uses); anything else is an empty list, and Home then shows a dash.
 */
export async function loadLeaseDates(): Promise<Record<string, string>> {
  try {
    if (reportingFixtureMode(process.env)) return { "KS-LAW": "2026-04-30", "NE-L27": "2029-09-30", "NE-LO": "2028-01-31", "MO-WOR": "TBD" };
    const access = salonAccess(process.env, (await cookies()).get(GATE_COOKIE)?.value);
    if (access.status !== "open") return {};
    const result = await loadSalonDataset();
    if (result.status !== "ok") return {};
    const out: Record<string, string> = {};
    for (const [code, lease] of Object.entries(result.data.LEASES ?? {})) {
      const expires = (lease as { expires?: unknown }).expires;
      if (typeof expires === "string") out[code] = expires;
    }
    return out;
  } catch {
    return {};
  }
}

/** The three comp sheets as of one report date (an older or newer date than the latest), for the report-date selector. */
export type DateSheets = { ytd: SheetData | null; rolling: SheetData | null; mtd: SheetData | null };

export async function loadCompForDate(date: string): Promise<{ ok: true; sheets: DateSheets } | { ok: false }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(await viewerMayReadFigures())) return { ok: false };
    if (reportingFixtureMode(process.env)) {
      const s = fixtureSheets();
      const at = (x: SheetData) => (x.periodEnd === date ? x : null);
      return { ok: true, sheets: { ytd: at(s.ytd), rolling: at(s.rolling), mtd: at(s.mtd) } };
    }
    const config = supabaseConfig(process.env);
    if (!config) return { ok: false };
    const supabase = await createRequestClient(config);
    const read = await supabase.rpc("reporting_read_comp", { p_period_end: date });
    if (read.error || !Array.isArray(read.data)) return { ok: false };
    const rows = onlyStc(read.data as CompRow[]);
    const sheet = (name: CompSheet): SheetData | null => {
      const mine = rows.filter((r) => r.sheet === name);
      return mine.length ? { periodEnd: date, rows: mine } : null;
    };
    return { ok: true, sheets: { ytd: sheet("ytd"), rolling: sheet("rolling"), mtd: sheet("mtd") } };
  } catch {
    return { ok: false };
  }
}

/** The Sales Totals report as of one date (the newest when none is given), with every date received: Financials' Sales Totals view. */
export type SalesLoad = { ok: true; dates: string[]; asOf: string | null; rows: SalesRow[] } | { ok: false };

export async function loadSalesTotals(date: string | null): Promise<SalesLoad> {
  try {
    if ((date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) || !(await viewerMayReadFigures())) return { ok: false };
    if (reportingFixtureMode(process.env)) {
      const dates: string[] = [...FIXTURE_SALES_DATES];
      const asOf = date && dates.includes(date) ? date : dates[0];
      return { ok: true, dates, asOf, rows: fixtureSales(asOf) };
    }
    const config = supabaseConfig(process.env);
    if (!config) return { ok: false };
    const supabase = await createRequestClient(config);
    const dates = await supabase.rpc("reporting_read_report_dates", { p_family: "sales_totals" });
    if (dates.error || !Array.isArray(dates.data)) return { ok: false };
    const list = (dates.data as { as_of: string }[]).map((d) => d.as_of).sort().reverse();
    const asOf = date && list.includes(date) ? date : (list[0] ?? null);
    if (!asOf) return { ok: true, dates: list, asOf: null, rows: [] };
    const read = await supabase.rpc("reporting_read_sales", { p_report_date: asOf });
    if (read.error || !Array.isArray(read.data)) return { ok: false };
    // Only the 15 Sun Tan City salons and the chain summary rows; nothing else leaves the server.
    const rows = (read.data as SalesRow[]).filter((r) => r.group_code !== null || (r.salon_code !== null && STC_SALON_CODES.includes(r.salon_code)));
    return { ok: true, dates: list, asOf, rows };
  } catch {
    return { ok: false };
  }
}
