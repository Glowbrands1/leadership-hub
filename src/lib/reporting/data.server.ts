import "server-only";

import { cookies } from "next/headers";
import { reportingFixtureMode, reportingShow } from "./show";
import { FIXTURE_DATES, FIXTURE_REJECTIONS, FIXTURE_STATUS, fixtureComp, fixtureHomeSales, fixtureSales, fixtureSpa } from "./fixture-data";
import { COMPANY_LOCATIONS } from "@/lib/data/company-locations";
import { TAB_FAMILY, homeFigures, type CompRow, type HomeReporting, type Rejection, type ReportingTab, type SalesRow, type SpaRow, type StatusRow } from "./view-model";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/**
 * Reads for the Reporting tab. Real data comes through the public.reporting_read_* functions AS THE SIGNED-IN PERSON; the database
 * decides who gets rows (hub_admin, or reporting_viewer once anyone is given it). Nothing here uses a service key.
 */
export type ReportingData =
  | { state: "off" }
  | { state: "no-access" }
  | { state: "unavailable" }
  | { state: "ready"; status: StatusRow[]; dates: string[]; asOf: string | null; rows: CompRow[] | SalesRow[] | SpaRow[]; rejections: Rejection[]; receivedAt: string | null };

/** hub_admin or reporting_viewer. Anything unclear is "no". (Navigation only; the database enforces.) */
export async function viewerMayReadReporting(): Promise<boolean> {
  if (!reportingShow(process.env)) return false;
  if (reportingFixtureMode(process.env)) return (await cookies()).get("fixture-viewer")?.value !== "manager";
  const config = supabaseConfig(process.env);
  if (!config) return false;
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("hub_my_roles");
  return !error && Array.isArray(data) && (data as string[]).some((r) => r === "hub_admin" || r === "reporting_viewer");
}

export async function loadReporting(tab: ReportingTab, requestedDate: string | null): Promise<ReportingData> {
  if (!reportingShow(process.env)) return { state: "off" };
  if (!(await viewerMayReadReporting())) return { state: "no-access" };
  const family = TAB_FAMILY[tab];
  const pick = (dates: string[]) => (requestedDate && dates.includes(requestedDate) ? requestedDate : dates[0] ?? null);

  if (reportingFixtureMode(process.env)) {
    const dates = FIXTURE_DATES[family as keyof typeof FIXTURE_DATES];
    const asOf = pick(dates);
    const rows = tab === "comp" ? fixtureComp() : tab === "sales" ? (asOf ? fixtureSales(asOf) : []) : fixtureSpa();
    return { state: "ready", status: FIXTURE_STATUS, dates, asOf, rows, rejections: FIXTURE_REJECTIONS[family] ?? [], receivedAt: rows.length ? "2026-11-02T13:05:00Z" : null };
  }

  const config = supabaseConfig(process.env);
  if (!config) return { state: "unavailable" };
  const supabase = await createRequestClient(config);
  const [status, dates] = await Promise.all([supabase.rpc("reporting_read_status"), supabase.rpc("reporting_read_report_dates", { p_family: family })]);
  if (status.error || dates.error || !Array.isArray(status.data) || !Array.isArray(dates.data)) return { state: "unavailable" };
  if (status.data.length === 0) return { state: "no-access" }; // the database gives a person without the role no rows at all
  const dateList = (dates.data as { as_of: string }[]).map((d) => d.as_of);
  const asOf = pick(dateList);
  let rows: CompRow[] | SalesRow[] | SpaRow[] = [];
  let rejections: Rejection[] = [];
  if (asOf) {
    const read = tab === "comp" ? supabase.rpc("reporting_read_comp", { p_period_end: asOf })
      : tab === "sales" ? supabase.rpc("reporting_read_sales", { p_report_date: asOf })
      : supabase.rpc("reporting_read_spa", { p_report_date: asOf });
    const [data, rejected] = await Promise.all([read, supabase.rpc("reporting_read_rejections", { p_family: family, p_as_of: asOf })]);
    if (data.error || rejected.error || !Array.isArray(data.data) || !Array.isArray(rejected.data)) return { state: "unavailable" };
    rows = data.data as CompRow[] | SalesRow[] | SpaRow[];
    rejections = rejected.data as Rejection[];
  }
  const receivedAt = (rows as { received_at: string }[]).reduce<string | null>((max, r) => (max === null || r.received_at > max ? r.received_at : max), null);
  return { state: "ready", status: status.data as StatusRow[], dates: dateList, asOf, rows, rejections, receivedAt };
}

/**
 * Real month-to-date Sales Totals for Home, or null: when Reporting is off, the person may not read it, there is no data yet, nothing lines
 * up with Home's locations, or anything goes wrong. Null means Home shows exactly what it shows today.
 */
export async function loadHomeReporting(): Promise<HomeReporting | null> {
  try {
    if (!reportingShow(process.env) || !(await viewerMayReadReporting())) return null;
    if (reportingFixtureMode(process.env)) return homeFigures(fixtureHomeSales(), COMPANY_LOCATIONS, true);
    const config = supabaseConfig(process.env);
    if (!config) return null;
    const supabase = await createRequestClient(config);
    const { data, error } = await supabase.rpc("reporting_read_sales", { p_report_date: null });
    if (error || !Array.isArray(data)) return null;
    return homeFigures(data as SalesRow[], COMPANY_LOCATIONS);
  } catch {
    return null;
  }
}
