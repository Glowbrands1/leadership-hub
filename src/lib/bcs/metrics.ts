import type { Unit } from "@/lib/reporting/view-model";

/**
 * Buff City Soap figures on Financials: the seven stores and the measures, shared by the parser, the database (the migration
 * 20270101120000_bcs_figures.sql seeds the same lists; metrics.test.ts keeps the two in step) and the pages.
 */

/** The seven Bowen / Midwest Soap Makers stores the Hub shows, in this order. No other BCS store is imported or shown. */
export const BCS_STORES = [
  { number: "0066", name: "Kearney", aliases: ["NE Kearney"] },
  { number: "0067", name: "Bellevue", aliases: ["NE Bellevue"] },
  { number: "0219", name: "Lee's Summit", aliases: ["MO Lees Summit", "MO Lee's Summit"] },
  { number: "0225", name: "Sioux Falls", aliases: ["SD Sioux Falls"] },
  { number: "0236", name: "Grand Island", aliases: ["NE Grand Island"] },
  { number: "0264", name: "Omaha Dodge", aliases: ["NE Omaha Dodge"] },
  { number: "0309", name: "Sioux Falls Dawley Farms", aliases: ["SD Dawley Farms", "SD Sioux Falls Dawley Farms"] },
] as const;
export type BcsStoreNumber = (typeof BCS_STORES)[number]["number"];
export const BCS_STORE_NUMBERS: string[] = BCS_STORES.map((s) => s.number);
export const bcsStoreLabel = (number: string) => {
  const s = BCS_STORES.find((x) => x.number === number);
  return s ? `${s.number} ${s.name}` : number;
};

const squash = (t: string) => t.replace(/[\s ]+/g, " ").trim().toLowerCase();
/**
 * The store a report row names. The summary sheets name stores only ("NE Bellevue"); the match is exact apart from letter case
 * and spacing (the same workbook writes both "SD Dawley farms" and "SD Dawley Farms"). Never fuzzy: an unknown name is no store.
 */
export function bcsStoreByName(name: string): BcsStoreNumber | null {
  const n = squash(name);
  return BCS_STORES.find((s) => s.aliases.some((a) => squash(a) === n))?.number ?? null;
}
/** A store number as the Consolidated pack writes it ("0066"; a number cell 66 is read the same). */
export function bcsStoreByNumber(raw: string): BcsStoreNumber | null {
  const t = raw.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = t.padStart(4, "0");
  return BCS_STORES.find((s) => s.number === n)?.number ?? null;
}

export type BcsWindow = "day" | "wtd" | "ptd" | "ytd";
export const BCS_WINDOW_LABEL: Record<BcsWindow, string> = { day: "Day", wtd: "Week to date", ptd: "Period to date", ytd: "Year to date" };

/** The measures, in the report's own order. `prior`: whether the report carries a 2025 column for it. */
export const BCS_METRICS = [
  { code: "net_sales_instore", label: "Net Sales (In-Store)", unit: "currency", prior: true, sum: true },
  { code: "net_sales_sfs", label: "Net Sales (SFS)", unit: "currency", prior: false, sum: true },
  { code: "net_sales_bopis", label: "Net Sales (BOPIS)", unit: "currency", prior: false, sum: true },
  { code: "net_sales_total", label: "Net Sales (Total)", unit: "currency", prior: false, sum: true },
  { code: "labor", label: "Labor", unit: "currency", prior: true, sum: true },
  { code: "labor_pct", label: "Labor %", unit: "percent", prior: false, sum: false },
  { code: "transactions_instore", label: "Transactions (In-Store)", unit: "count", prior: true, sum: true },
  { code: "transactions_total", label: "Transactions (Total)", unit: "count", prior: false, sum: true },
  { code: "aov_instore", label: "$ per Transaction (In-Store)", unit: "currency", prior: true, sum: false },
  { code: "aov_total", label: "$ per Transaction (Total)", unit: "currency", prior: false, sum: false },
  { code: "items_sold", label: "Items Sold", unit: "count", prior: true, sum: true },
  { code: "avg_per_item", label: "Average $ per Item", unit: "currency", prior: true, sum: false },
  { code: "items_per_transaction", label: "Items per Transaction", unit: "ratio", prior: true, sum: false },
  { code: "addon_sales", label: "Add-On Sales", unit: "currency", prior: true, sum: true },
  { code: "addon_per_transaction", label: "Add-On $ per Transaction", unit: "currency", prior: true, sum: false },
  { code: "laundry_sales", label: "Laundry Sales", unit: "currency", prior: true, sum: true },
  { code: "laundry_pct", label: "Laundry Rev %", unit: "percent", prior: true, sum: false },
  { code: "laundry_per_transaction", label: "Laundry Sales per Transaction", unit: "currency", prior: true, sum: false },
] as const satisfies readonly { code: string; label: string; unit: Unit; prior: boolean; sum: boolean }[];
export type BcsMetricCode = (typeof BCS_METRICS)[number]["code"];
export const bcsMetric = (code: string) => BCS_METRICS.find((m) => m.code === code);

/** One figure as stored and read back (public.bcs_figures_read). A null prior_value is a 2025 figure the report does not have yet. */
export interface BcsFact {
  window: BcsWindow;
  source: "summary" | "daily_data";
  period_start: string | null;
  period_end: string;
  prior_start: string | null;
  prior_end: string | null;
  store_number: string;
  metric_code: string;
  current_value: number | null;
  prior_value: number | null;
  pct_change: number | null;
}
