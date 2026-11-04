import { combinePpta } from "@/lib/reporting/vendor/sunny@9879bcd/ppta";
import { SALES_TOTALS_MEASURES } from "@/lib/reporting/vendor/sunny@9879bcd/sales-totals/metric-map";
import type { SalesRow, Unit } from "@/lib/reporting/view-model";
import { STC_SALONS } from "./comp";

/**
 * Ask Sunny's Sales Totals view, from the Sales Totals report only. Pure functions.
 * Rules carried over from the source: salon figures are each salon's own; the summary block holds per-salon AVERAGES for the whole
 * chain (never totals); PPTA is a rate that is only ever combined weighted by tans; an absent figure stays absent (never 0).
 */
export type SalesWindow = "daily" | "mtd";
export type ChainScope = "all_salons" | "stc_consolidated" | "stc_franchisees";
export const CHAIN_SCOPES: { value: ChainScope; label: string }[] = [
  { value: "all_salons", label: "All Salons" },
  { value: "stc_consolidated", label: "STC Consolidated" },
  { value: "stc_franchisees", label: "STC Franchisees" },
];
export const SALES_MEASURE_OPTIONS = SALES_TOTALS_MEASURES.map((m) => ({ value: m.code, label: m.label }));

export interface SalesCard {
  code: string;
  label: string;
  unit: Unit;
  /** Sum across the selected salons, or the tans-weighted PPTA. Null when nothing was reported. */
  value: number | null;
  kind: "sum" | "ppta";
  /** Salons that contributed a figure. */
  salons: number;
  /** Plain average per selected salon (not for PPTA). */
  average: number | null;
  /** The chain's own per-salon average for the chosen scope, with its salon count. */
  chain: { value: number; salons: number | null } | null;
}
export interface SalesSalonLine {
  code: string;
  name: string;
  storeNumber: string;
  value: number | null;
}
export interface SalesView {
  cards: SalesCard[];
  /** The chosen measure for every selected salon, highest first (absent last). */
  lines: SalesSalonLine[];
  selected: number;
}

const unitOf = (code: string): Unit => (SALES_TOTALS_MEASURES.find((m) => m.code === code)?.unit as Unit) ?? "count";

export function salesView(rows: SalesRow[], win: SalesWindow, salonCode: string | "all", scope: ChainScope, measure: string): SalesView {
  const pick = salonCode === "all" ? STC_SALONS : STC_SALONS.filter((s) => s.code === salonCode);
  const value = (code: string, m: string): number | null => {
    const r = rows.find((x) => x.salon_code === code && x.win === win && x.metric_code === m);
    return r && Number.isFinite(Number(r.value)) ? Number(r.value) : null;
  };
  const chainValue = (m: string) => {
    const r = rows.find((x) => x.group_code === scope && x.win === win && x.metric_code === m);
    return r && Number.isFinite(Number(r.value)) ? { value: Number(r.value), salons: r.salon_count } : null;
  };
  const cards: SalesCard[] = SALES_TOTALS_MEASURES.map((m) => {
    const vals = pick.map((s) => value(s.code, m.code)).filter((v): v is number => v !== null);
    if (m.code === "ppta") {
      const c = combinePpta(pick.map((s) => ({ ppta: value(s.code, "ppta"), tans: value(s.code, "tans") })));
      return { code: m.code, label: m.label, unit: m.unit as Unit, value: c.value, kind: "ppta", salons: c.contributingSalons, average: null, chain: chainValue(m.code) };
    }
    const sum = vals.reduce((a, v) => a + v, 0);
    return { code: m.code, label: m.label, unit: m.unit as Unit, value: vals.length ? sum : null, kind: "sum", salons: vals.length, average: vals.length ? sum / vals.length : null, chain: chainValue(m.code) };
  });
  const lines = pick
    .map((s) => ({ code: s.code, name: s.name, storeNumber: s.storeNumber, value: value(s.code, measure) }))
    .sort((a, b) => (a.value === null ? 1 : b.value === null ? -1 : b.value - a.value));
  return { cards, lines, selected: pick.length };
}

export const measureUnit = unitOf;
