import { KNOWN_METRICS_BY_CODE } from "./vendor/sunny@9879bcd/comp-sales/metric-catalogue";
import { SALES_TOTALS_MEASURES } from "./vendor/sunny@9879bcd/sales-totals/metric-map";
import { SPA_ENGAGEMENT_MEASURES, SPA_ENGAGEMENT_RANK_METRICS } from "./vendor/sunny@9879bcd/spa-engagement/metric-map";

/** What the Reporting tab shows, built from the rows of the public.reporting_read_* functions. Pure and tested. */
export type ReportingTab = "comp" | "sales" | "spa";
export const TAB_FAMILY: Record<ReportingTab, string> = { comp: "comp_report", sales: "sales_totals", spa: "spa_engagement" };
export const TAB_LABEL: Record<ReportingTab, string> = { comp: "Comp Report", sales: "Sales Totals", spa: "Spa" };

export interface StatusRow {
  family: string; label: string; enabled: boolean; last_success_at: string | null; as_of: string | null;
  rows_written: number | null; rejected_salons: number | null; skipped_blank_company: number | null; last_failure_reason: string | null; last_failure_at: string | null;
}
export interface CompRow { salon_code: string; salon_name: string; company: string | null; sheet: string; period_end: string; metric_code: string; basis_year: number | null; value: number; received_at: string }
export interface SalesRow { salon_code: string | null; salon_name: string | null; company: string | null; group_code: string | null; salon_count: number | null; report_date: string; win: string; metric_code: string; value: number; received_at: string }
export interface SpaRow { salon_code: string; salon_name: string; company: string | null; report_date: string; metric_code: string; value: number; received_at: string }
export interface Rejection { identifier: string; row_count: number }

export type Unit = "currency" | "count" | "percent" | "ratio" | "rank";

/** Percent values are stored as fractions (0.0412 is 4.12%). */
export function formatValue(value: number | null, unit: Unit): string {
  if (value === null || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "currency": return value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case "count":
    case "rank": return Math.round(value).toLocaleString("en-US");
    case "percent": return `${(value * 100).toFixed(1)}%`;
    case "ratio": return value.toFixed(2);
  }
}

export interface Column { key: string; label: string; sub?: string; unit: Unit }
export interface TableRow { key: string; name: string; company: string | null; cells: (number | null)[] }
export interface SummaryRow { key: string; label: string; salonCount: number | null; cells: (number | null)[] }
export interface Table { columns: Column[]; rows: TableRow[]; summary: SummaryRow[]; companies: string[] }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
export const companiesOf = (rows: { company: string | null }[]) => [...new Set(rows.map((r) => r.company).filter((c): c is string => !!c))].sort();
const keep = <T extends { company: string | null }>(rows: T[], company: string | null) => (company ? rows.filter((r) => r.company === company) : rows);

/* ---------------- Sales Totals ---------------- */
const SALES_WINDOWS: [string, string][] = [["daily", "Previous Day"], ["mtd", "Month to Date"]];

export function salesTable(all: SalesRow[], company: string | null): Table {
  const columns: Column[] = SALES_TOTALS_MEASURES.flatMap((m) => SALES_WINDOWS.map(([win, label]) => ({
    key: `${m.code}|${win}`, label: m.label, sub: label, unit: m.unit as Unit,
  })));
  const index = new Map(columns.map((c, i) => [c.key, i]));
  const salons = new Map<string, TableRow>();
  for (const r of keep(all.filter((x) => x.salon_code), company)) {
    const row = salons.get(r.salon_code!) ?? { key: r.salon_code!, name: r.salon_name ?? r.salon_code!, company: r.company, cells: columns.map(() => null) };
    const at = index.get(`${r.metric_code}|${r.win}`);
    if (at !== undefined) row.cells[at] = r.value;
    salons.set(r.salon_code!, row);
  }
  // Summary rows are per-salon AVERAGES over the whole report, with the salon count: never totals, and not company-filtered.
  const groups = new Map<string, SummaryRow>();
  const label: Record<string, string> = { all_salons: "All Salons", stc_consolidated: "STC Consolidated", stc_franchisees: "STC Franchisees" };
  for (const r of all.filter((x) => x.group_code)) {
    const row = groups.get(r.group_code!) ?? { key: r.group_code!, label: label[r.group_code!] ?? r.group_code!, salonCount: r.salon_count, cells: columns.map(() => null) };
    const at = index.get(`${r.metric_code}|${r.win}`);
    if (at !== undefined) row.cells[at] = r.value;
    groups.set(r.group_code!, row);
  }
  return { columns, rows: [...salons.values()].sort(byName), summary: [...groups.values()], companies: companiesOf(all.filter((x) => x.salon_code)) };
}

/* ---------------- Spa Engagement ---------------- */
export function spaTable(all: SpaRow[], company: string | null): Table {
  const measures: Column[] = [
    ...SPA_ENGAGEMENT_MEASURES.map((m) => ({ key: m.code, label: m.label, unit: m.unit as Unit })),
    ...SPA_ENGAGEMENT_RANK_METRICS.map((m) => ({ key: m.code, label: `Rank: ${m.measureCode.replace(/_/g, " ")}`, unit: "rank" as Unit })),
  ];
  const index = new Map(measures.map((c, i) => [c.key, i]));
  const salons = new Map<string, TableRow>();
  for (const r of keep(all, company)) {
    const row = salons.get(r.salon_code) ?? { key: r.salon_code, name: r.salon_name, company: r.company, cells: measures.map(() => null) };
    const at = index.get(r.metric_code);
    if (at !== undefined) row.cells[at] = r.value;
    salons.set(r.salon_code, row);
  }
  return { columns: measures, rows: [...salons.values()].sort(byName), summary: [], companies: companiesOf(all) };
}

/* ---------------- Comp Report ---------------- */
export type CompSheet = "mtd" | "ytd" | "rolling";
export const COMP_SHEETS: { value: CompSheet; label: string }[] = [
  { value: "mtd", label: "Month to date" }, { value: "ytd", label: "Year to date" }, { value: "rolling", label: "Rolling 3 / 6 / 9 / 12 months" },
];
/** The sheets that actually hold rows for the date being shown, in reading order. */
export function compSheetsPresent(rows: CompRow[]): CompSheet[] {
  const present = new Set(rows.map((r) => r.sheet));
  return COMP_SHEETS.map((s) => s.value).filter((v) => present.has(v));
}

/** The requested sheet if it has rows for this date, otherwise the first sheet that does (so the tab never opens empty when other sheets have data). */
export function pickCompSheet(rows: CompRow[], requested: CompSheet | null): CompSheet {
  const present = compSheetsPresent(rows);
  if (requested && present.includes(requested)) return requested;
  return present[0] ?? requested ?? "mtd";
}

const BASE_STEMS = ["total_revenue", "otc_revenue", "eft_revenue", "uv_tans", "sunless_tans", "spa_sessions", "unique_tanners", "total_tans"];
const ROLLING_STEMS = ["total_revenue", "total_tans"];
const ROLLING_WINDOWS = [3, 6, 9, 12];

export const compStemLabel = (stem: string) => KNOWN_METRICS_BY_CODE.get(stem)?.label ?? stem;
const unitOf = (code: string): Unit => (KNOWN_METRICS_BY_CODE.get(code)?.unit === "percent" ? "percent" : KNOWN_METRICS_BY_CODE.get(code)?.unit === "currency" ? "currency" : "count");

export function compStems(sheet: CompSheet, rows: CompRow[]): string[] {
  const present = new Set(rows.filter((r) => r.sheet === sheet).map((r) => r.metric_code));
  const wanted = sheet === "rolling" ? ROLLING_STEMS : BASE_STEMS;
  return wanted.filter((stem) => (sheet === "rolling" ? ROLLING_WINDOWS.some((w) => present.has(`${stem}_last_${w}m_current`)) : present.has(stem)));
}

export function compTable(all: CompRow[], sheet: CompSheet, stem: string, company: string | null): Table {
  const rows = keep(all.filter((r) => r.sheet === sheet), company);
  let columns: Column[];
  let spec: { code: string; year: number | null }[];
  if (sheet === "rolling") {
    spec = ROLLING_WINDOWS.flatMap((w) => (["current", "prior", "pct_change"] as const).map((kind) => ({ code: `${stem}_last_${w}m_${kind}`, year: null })));
    columns = ROLLING_WINDOWS.flatMap((w) => [
      { key: `${stem}_last_${w}m_current`, label: `Last ${w} months`, sub: "This year", unit: unitOf(stem) },
      { key: `${stem}_last_${w}m_prior`, label: `Last ${w} months`, sub: "Prior year", unit: unitOf(stem) },
      { key: `${stem}_last_${w}m_pct_change`, label: `Last ${w} months`, sub: "% change", unit: "percent" as Unit },
    ]);
  } else {
    const years = (code: string) => [...new Set(rows.filter((r) => r.metric_code === code && r.basis_year !== null).map((r) => r.basis_year!))].sort((a, b) => b - a);
    spec = [...years(stem).map((year) => ({ code: stem, year })), ...years(`${stem}_pct_change`).map((year) => ({ code: `${stem}_pct_change`, year }))];
    columns = spec.map(({ code, year }) => ({ key: `${code}|${year}`, label: code.endsWith("_pct_change") ? `% change vs ${year}` : String(year), unit: unitOf(code) }));
  }
  const index = new Map(spec.map((s, i) => [`${s.code}|${s.year}`, i]));
  const salons = new Map<string, TableRow>();
  for (const r of rows) {
    const at = index.get(`${r.metric_code}|${sheet === "rolling" ? null : r.basis_year}`);
    if (at === undefined) continue;
    const row = salons.get(r.salon_code) ?? { key: r.salon_code, name: r.salon_name, company: r.company, cells: columns.map(() => null) };
    row.cells[at] = r.value;
    salons.set(r.salon_code, row);
  }
  return { columns, rows: [...salons.values()].sort(byName), summary: [], companies: companiesOf(all.filter((r) => r.sheet === sheet)) };
}

/* ---------------- freshness ---------------- */
/** Days after which a family's newest report is flagged as possibly out of date (a daily report vs weekly/monthly ones). */
export const STALE_AFTER_DAYS: Record<ReportingTab, number> = { sales: 3, comp: 10, spa: 10 };

export function daysOld(asOf: string, todayIso: string): number {
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${todayIso}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000);
}

/* ---------------- Home ---------------- */
export interface HomeReporting {
  /** The Sales Totals report date these figures are as of (ISO). */
  asOf: string;
  receivedAt: string | null;
  /** Month-to-date figures per Home location id (src/lib/data/company-locations.ts). Only locations the report placed are present. */
  byLocation: Record<string, { revenue: number | null; tans: number | null }>;
  /** True when the figures are synthetic fixture data (never on production). */
  synthetic: boolean;
}

/**
 * Month-to-date Sales Totals per Home location. A row belongs to a location when its salon code is that location's Salon Details code.
 * Rows for salons Home does not list are ignored here (they still show on the Reporting tab); summary rows are never used (they are
 * averages). Returns null when nothing lines up, so Home falls back to exactly what it shows today.
 */
export function homeFigures(rows: SalesRow[], locations: { id: string; salonCode?: string }[], synthetic = false): HomeReporting | null {
  const idByCode = new Map(locations.filter((l) => l.salonCode).map((l) => [l.salonCode!, l.id]));
  const byLocation: HomeReporting["byLocation"] = {};
  let asOf: string | null = null;
  let receivedAt: string | null = null;
  for (const r of rows) {
    if (!r.salon_code || r.win !== "mtd") continue;
    const id = idByCode.get(r.salon_code);
    if (!id) continue;
    const entry = (byLocation[id] ??= { revenue: null, tans: null });
    if (r.metric_code === "grand_total") entry.revenue = r.value;
    else if (r.metric_code === "tans") entry.tans = r.value;
    else continue;
    if (asOf === null || r.report_date > asOf) asOf = r.report_date;
    if (receivedAt === null || r.received_at > receivedAt) receivedAt = r.received_at;
  }
  return asOf && Object.keys(byLocation).length > 0 ? { asOf, receivedAt, byLocation, synthetic } : null;
}
