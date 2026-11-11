import { COMPANY_LOCATIONS } from "@/lib/data/company-locations";
import { compStemLabel, formatValue, type CompRow, type CompSheet, type Unit } from "@/lib/reporting/view-model";

/**
 * Real Sun Tan City figures for Home and Financials, from the Comp Report ONLY (rows from public.reporting_read_comp).
 * Pure functions: the loader, the pages and the tests share them. Percent values are stored as fractions (0.0935 is 9.35%).
 */

/** The 15 Sun Tan City salons Home lists: the comp report's rows are matched to them by Salon Details code. */
export const STC_SALONS = COMPANY_LOCATIONS.filter((l) => l.company === "sun-tan-city" && l.salonCode).map((l) => ({ code: l.salonCode!, name: l.name, storeNumber: l.storeNumber ?? "" }));
export const STC_SALON_CODES: string[] = STC_SALONS.map((s) => s.code);

/** Ask Sunny's metric selector order (the Comp Report's own). */
export const MEASURE_ORDER = ["otc_revenue", "eft_revenue", "total_revenue", "uv_tans", "sunless_tans", "spa_sessions", "unique_tanners", "total_tans"] as const;

/* ── The top revenue cards ─────────────────────────────────────────────── */

export type RevenueCard =
  | {
      state: "ok";
      /** The year of the "current" figure (e.g. 2026) and its comparison (2025). */
      year: number;
      priorYear: number;
      current: number;
      prior: number;
      /** current - prior, in dollars. */
      change: number;
      /** change / prior as a fraction, or null when the prior figure is zero. */
      pct: number | null;
      /** Stores that carry BOTH years (the only ones summed) and how many were expected. */
      stores: number;
      expected: number;
      /** The report date these figures are as of (ISO). */
      periodEnd: string;
      /** Which period: year to date (the 'ytd' sheet) or month to date (the 'rolling' sheet). */
      period: "ytd" | "mtd";
    }
  | { state: "unavailable"; reason: string };

/**
 * Chain YTD revenue: the sum, over the stores that carry BOTH the current and the prior-year Total Revenue value for this report date, of
 * each year; the % change is (current - prior) / prior of those two sums (never an average of store percents). Rows come from the
 * 'ytd' sheet at one period end. A store missing either year is left out of both sums, so the two totals always cover the same stores.
 */
export function chainRevenue(rows: CompRow[], salonCodes: readonly string[], period: "ytd" | "mtd" = "ytd"): RevenueCard {
  const sheet = period === "ytd" ? "ytd" : "rolling";
  const word = period === "ytd" ? "year-to-date" : "month-to-date";
  const ytd = rows.filter((r) => r.sheet === sheet && r.metric_code === "total_revenue" && salonCodes.includes(r.salon_code) && r.basis_year !== null);
  if (ytd.length === 0) return { state: "unavailable", reason: `No ${word} comp report has been received for this date.` };
  const periodEnd = ytd.reduce((max, r) => (r.period_end > max ? r.period_end : max), "");
  const here = ytd.filter((r) => r.period_end === periodEnd);
  const year = Math.max(...here.map((r) => r.basis_year!));
  const priorYear = year - 1;
  const byStore = new Map<string, { cur?: number; prior?: number }>();
  for (const r of here) {
    const e = byStore.get(r.salon_code) ?? {};
    if (r.basis_year === year) e.cur = Number(r.value);
    else if (r.basis_year === priorYear) e.prior = Number(r.value);
    byStore.set(r.salon_code, e);
  }
  let current = 0;
  let prior = 0;
  let stores = 0;
  for (const e of byStore.values()) {
    if (e.cur === undefined || e.prior === undefined || !Number.isFinite(e.cur) || !Number.isFinite(e.prior)) continue;
    current += e.cur;
    prior += e.prior;
    stores++;
  }
  if (stores === 0) return { state: "unavailable", reason: `No store has both ${year} and ${priorYear} ${word} revenue yet.` };
  const change = current - prior;
  return { state: "ok", year, priorYear, current, prior, change, pct: prior !== 0 ? change / prior : null, stores, expected: salonCodes.length, periodEnd, period };
}

export type Direction = "up" | "down" | "flat";
export const directionOf = (change: number): Direction => (change > 0 ? "up" : change < 0 ? "down" : "flat");

/** "+$487,573", "-$12,000", "$0": the sign is always written, so the direction never rests on colour or an arrow alone. */
export function formatDollarChange(change: number): string {
  const abs = Math.abs(Math.round(change)).toLocaleString("en-US");
  return change > 0 ? `+$${abs}` : change < 0 ? `-$${abs}` : "$0";
}
export function formatPctChange(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  const v = (pct * 100).toFixed(1);
  return pct > 0 && Number(v) !== 0 ? `+${v}%` : `${v}%`;
}
export const formatWholeDollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/* ── One store's comp report ───────────────────────────────────────────── */

export interface Descriptors {
  /** The source's revenue rank (1 is best) and quintile, when the report carried them. */
  rank: number | null;
  quintile: string | null;
}

export interface CompLine {
  code: string;
  label: string;
  unit: Unit;
  current: number | null;
  /** The comparison year's value (null for a reference-only year, or when absent). */
  prior: number | null;
  /** The source's own % change (a fraction), never recomputed. */
  change: number | null;
}
export interface StoreCompTable {
  sheet: CompSheet;
  periodEnd: string;
  year: number;
  /** Null when this year has nothing to compare with in this report (e.g. YTD 2025: Ask Sunny has no YTD vs 2024). */
  priorYear: number | null;
  lines: CompLine[];
}

const unitFor = (stem: string): Unit => (stem.endsWith("revenue") ? "currency" : "count");

/** The years a sheet's base measures carry, newest first (YTD: 2026 and 2025; the vs-2024 MTD sheet: 2026 and 2024). */
export function sheetYears(rows: CompRow[], sheet: CompSheet): number[] {
  const base = new Set<string>(MEASURE_ORDER);
  return [...new Set(rows.filter((r) => r.sheet === sheet && base.has(r.metric_code) && r.basis_year !== null).map((r) => r.basis_year!))].sort((a, b) => b - a);
}

/**
 * One store's rows for one sheet at one report date, in Ask Sunny's measure order and naming: measure, this year, the comparison year, Change (%),
 * An absent figure stays null (shown as "Unavailable"), never zero. Returns null when this sheet has no figures for the year.
 */
export function storeCompTable(rows: CompRow[], salonCode: string, sheet: CompSheet, year: number): StoreCompTable | null {
  const mine = rows.filter((r) => r.sheet === sheet && r.salon_code === salonCode);
  if (mine.length === 0) return null;
  const periodEnd = mine.reduce((max, r) => (r.period_end > max ? r.period_end : max), "");
  const here = mine.filter((r) => r.period_end === periodEnd);
  const years = sheetYears(here, sheet);
  if (!years.includes(year)) return null;
  const priorYear = years.find((y) => y < year) ?? null;
  const value = (code: string, y: number | null) => {
    const r = here.find((x) => x.metric_code === code && x.basis_year === y);
    return r ? Number(r.value) : null;
  };
  const lines: CompLine[] = MEASURE_ORDER.map((code) => ({
    code,
    label: compStemLabel(code),
    unit: unitFor(code),
    current: value(code, year),
    prior: priorYear === null ? null : value(code, priorYear),
    change: priorYear === null ? null : value(`${code}_pct_change`, priorYear),
  })).filter((l) => l.current !== null || l.prior !== null || l.change !== null);
  if (lines.length === 0) return null;
  return { sheet, periodEnd, year, priorYear, lines };
}

export const formatCompValue = (v: number | null, unit: Unit) => (v === null ? "Unavailable" : formatValue(v, unit));
export const formatCompChange = (v: number | null) => (v === null ? "Unavailable" : formatPctChange(v));

/* ── All stores for one measure ────────────────────────────────────────── */

export interface AllStoresLine {
  code: string;
  storeNumber: string;
  name: string;
  current: number | null;
  prior: number | null;
  /** The source's own % change (a fraction), never recomputed. */
  change: number | null;
}
export interface AllStoresTable {
  sheet: CompSheet;
  periodEnd: string;
  year: number;
  priorYear: number | null;
  measure: string;
  unit: Unit;
  lines: AllStoresLine[];
  /** Worked out from the stores above, only over stores that carry both years (null for a reference-only year). */
  total: { current: number; prior: number; change: number | null; stores: number } | null;
}

/** Every Sun Tan City store for one measure on one sheet, in the store list's order, as in Ask Sunny's "all locations" view. */
export function allStoresTable(rows: CompRow[], sheet: CompSheet, year: number, measure: string): AllStoresTable | null {
  const per = STC_SALONS.map((s) => ({ s, t: storeCompTable(rows, s.code, sheet, year) }));
  const found = per.filter((x) => x.t);
  if (found.length === 0) return null;
  const first = found[0].t!;
  const lines: AllStoresLine[] = per.map(({ s, t }) => {
    const l = t?.lines.find((x) => x.code === measure);
    return { code: s.code, storeNumber: s.storeNumber, name: s.name, current: l?.current ?? null, prior: l?.prior ?? null, change: l?.change ?? null };
  });
  if (lines.every((l) => l.current === null && l.prior === null)) return null;
  let total: AllStoresTable["total"] = null;
  if (first.priorYear !== null) {
    const both = lines.filter((l) => l.current !== null && l.prior !== null);
    if (both.length) {
      const current = both.reduce((a, l) => a + l.current!, 0);
      const prior = both.reduce((a, l) => a + l.prior!, 0);
      total = { current, prior, change: prior !== 0 ? (current - prior) / prior : null, stores: both.length };
    }
  }
  return { sheet, periodEnd: first.periodEnd, year, priorYear: first.priorYear, measure, unit: unitFor(measure), lines, total };
}

/** One entry per month that has a comp report: the newest report date in that month ("October 2026"), newest month first. */
export function monthChoices(dates: readonly string[]): { value: string; label: string }[] {
  const newest = new Map<string, string>();
  for (const d of dates) {
    const m = d.slice(0, 7);
    if (!newest.has(m) || d > newest.get(m)!) newest.set(m, d);
  }
  return [...newest.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([m, d]) => ({ value: d, label: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) }));
}
