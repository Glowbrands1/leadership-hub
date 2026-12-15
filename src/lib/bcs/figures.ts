import { BCS_METRICS, BCS_STORES, bcsMetric, type BcsFact, type BcsWindow } from "./metrics";
import type { Unit } from "@/lib/reporting/view-model";

/**
 * Buff City Soap figures for the Financials cards, Comp Report and Sales Totals. Pure functions over the facts of one through date.
 * Rules, the same as Sun Tan City's: a total is only ever added up from the seven stores' own figures, a comparison only over
 * stores that carry BOTH years, and a missing 2025 figure stays missing ("pending"), never zero and never estimated.
 */

const EXPECTED = BCS_STORES.length;
const yearOf = (iso: string | null) => (iso ? Number(iso.slice(0, 4)) : null);

export type BcsRevenueCard =
  | {
      state: "ok";
      window: "ytd" | "ptd";
      /** In-store net sales summed over `stores`. */
      current: number;
      /** Null while the report has no 2025 figure for these stores: shown as pending. */
      prior: number | null;
      change: number | null;
      pct: number | null;
      /** Stores summed, and how many were expected (7). With a comparison, only stores that carry both years. */
      stores: number;
      expected: number;
      periodStart: string | null;
      periodEnd: string;
      priorYear: number;
    }
  | { state: "unavailable"; reason: string };

/** The seven stores' in-store net sales for one window (year to date or period to date), against 2025 where the report has it. */
export function bcsRevenueCard(facts: BcsFact[], window: "ytd" | "ptd"): BcsRevenueCard {
  const word = window === "ytd" ? "year-to-date" : "period-to-date";
  const rows = facts.filter((f) => f.window === window && f.metric_code === "net_sales_instore" && f.current_value !== null && BCS_STORES.some((s) => s.number === f.store_number));
  if (rows.length === 0) return { state: "unavailable", reason: `No ${word} figures have been imported from the BCS Daily Summary yet.` };
  const periodEnd = rows[0].period_end;
  const periodStart = rows[0].period_start;
  const priorYear = yearOf(rows.find((r) => r.prior_end)?.prior_end ?? null) ?? Number(periodEnd.slice(0, 4)) - 1;
  const both = rows.filter((r) => r.prior_value !== null);
  // No store has 2025 yet: this year's total over every store, 2025 pending.
  if (both.length === 0) {
    const current = rows.reduce((a, r) => a + Number(r.current_value), 0);
    return { state: "ok", window, current, prior: null, change: null, pct: null, stores: rows.length, expected: EXPECTED, periodStart, periodEnd, priorYear };
  }
  const current = both.reduce((a, r) => a + Number(r.current_value), 0);
  const prior = both.reduce((a, r) => a + Number(r.prior_value), 0);
  const change = current - prior;
  return { state: "ok", window, current, prior, change, pct: prior !== 0 ? change / prior : null, stores: both.length, expected: EXPECTED, periodStart, periodEnd, priorYear };
}

/* ── One store, every measure ──────────────────────────────────────────── */

export interface BcsLine {
  code: string;
  label: string;
  unit: Unit;
  current: number | null;
  /** Null: pending (the report has no 2025 figure for it yet). */
  prior: number | null;
  /** The report's own % change (a fraction), only alongside a 2025 figure. */
  change: number | null;
}
export interface BcsStoreTable {
  window: BcsWindow;
  periodStart: string | null;
  periodEnd: string;
  year: number;
  priorYear: number;
  lines: BcsLine[];
}

export function bcsStoreTable(facts: BcsFact[], store: string, window: BcsWindow): BcsStoreTable | null {
  const mine = facts.filter((f) => f.window === window && f.store_number === store);
  if (mine.length === 0) return null;
  const first = mine[0];
  const lines = BCS_METRICS.map((m) => {
    const f = mine.find((x) => x.metric_code === m.code);
    return { code: m.code, label: m.label, unit: m.unit as Unit, current: f?.current_value ?? null, prior: f?.prior_value ?? null, change: f?.prior_value != null ? (f.pct_change ?? null) : null };
  }).filter((l) => l.current !== null || l.prior !== null);
  if (lines.length === 0) return null;
  const priorYear = yearOf(first.prior_end) ?? Number(first.period_end.slice(0, 4)) - 1;
  return { window, periodStart: first.period_start, periodEnd: first.period_end, year: priorYear + 1, priorYear, lines };
}

/* ── Every store, one measure ──────────────────────────────────────────── */

export interface BcsAllStores {
  window: BcsWindow;
  periodStart: string | null;
  periodEnd: string;
  priorYear: number;
  unit: Unit;
  lines: { number: string; name: string; current: number | null; prior: number | null; change: number | null }[];
  /** Added up from the stores above (only for measures that add up: sales, labor, transactions, items). The 2025 total and the
   *  change only over the stores that carry both years; null when none does (pending). */
  total: { current: number; stores: number; prior: number | null; priorStores: number; change: number | null } | null;
}

export function bcsAllStores(facts: BcsFact[], window: BcsWindow, metric: string): BcsAllStores | null {
  const m = bcsMetric(metric);
  const rows = facts.filter((f) => f.window === window);
  if (!m || rows.length === 0) return null;
  const first = rows[0];
  const lines = BCS_STORES.map((s) => {
    const f = rows.find((x) => x.store_number === s.number && x.metric_code === metric);
    return { number: s.number, name: s.name, current: f?.current_value ?? null, prior: f?.prior_value ?? null, change: f?.prior_value != null ? (f.pct_change ?? null) : null };
  });
  if (lines.every((l) => l.current === null && l.prior === null)) return null;
  let total: BcsAllStores["total"] = null;
  if (m.sum) {
    const cur = lines.filter((l) => l.current !== null);
    const both = cur.filter((l) => l.prior !== null);
    const bothCur = both.reduce((a, l) => a + l.current!, 0);
    const bothPrior = both.reduce((a, l) => a + l.prior!, 0);
    total = {
      current: cur.reduce((a, l) => a + l.current!, 0),
      stores: cur.length,
      prior: both.length ? bothPrior : null,
      priorStores: both.length,
      change: both.length && bothPrior !== 0 ? (bothCur - bothPrior) / bothPrior : null,
    };
  }
  return { window, periodStart: first.period_start, periodEnd: first.period_end, priorYear: yearOf(first.prior_end) ?? Number(first.period_end.slice(0, 4)) - 1, unit: m.unit as Unit, lines, total };
}

/* ── Sales Totals: day / week / period ─────────────────────────────────── */

export interface BcsSalesCard {
  code: string;
  label: string;
  unit: Unit;
  value: number | null;
  /** 2025 for the same stores, only when every one of them has it; otherwise null (pending). */
  prior: number | null;
  change: number | null;
  stores: number;
  note: string;
}
export interface BcsSalesLine {
  number: string;
  name: string;
  net: number | null;
  prior: number | null;
  change: number | null;
  transactions: number | null;
  aov: number | null;
  laborPct: number | null;
}

const val = (rows: BcsFact[], store: string, metric: string) => rows.find((f) => f.store_number === store && f.metric_code === metric);

export function bcsSalesView(facts: BcsFact[], window: BcsWindow, store: string | "all"): { cards: BcsSalesCard[]; lines: BcsSalesLine[]; selected: number; periodStart: string | null; periodEnd: string | null } {
  const rows = facts.filter((f) => f.window === window);
  const pick = store === "all" ? BCS_STORES : BCS_STORES.filter((s) => s.number === store);
  const sum = (metric: string) => {
    const got = pick.map((s) => val(rows, s.number, metric)).filter((f): f is BcsFact => !!f && f.current_value !== null);
    const value = got.length ? got.reduce((a, f) => a + Number(f.current_value), 0) : null;
    const allPrior = got.length > 0 && got.every((f) => f.prior_value !== null);
    const prior = allPrior ? got.reduce((a, f) => a + Number(f.prior_value), 0) : null;
    return { value, prior, stores: got.length, change: value !== null && prior !== null && prior !== 0 ? (value - prior) / prior : null };
  };
  const net = sum("net_sales_instore");
  const tx = sum("transactions_instore");
  const labor = sum("labor");
  // $ per transaction over several stores: their sales divided by their transactions (as the report's own total row does), never an average of averages.
  const aovValue = net.value !== null && tx.value ? net.value / tx.value : null;
  const aovPrior = net.prior !== null && tx.prior ? net.prior / tx.prior : null;
  const note = (n: number) => (n === 0 ? "Not reported" : pick.length === 1 ? "" : `Sum across ${n} stores`);
  const cards: BcsSalesCard[] = [
    { code: "net_sales_instore", label: "Net Sales (In-Store)", unit: "currency", value: net.value, prior: net.prior, change: net.change, stores: net.stores, note: note(net.stores) },
    { code: "transactions_instore", label: "Transactions (In-Store)", unit: "count", value: tx.value, prior: tx.prior, change: tx.change, stores: tx.stores, note: note(tx.stores) },
    { code: "aov_instore", label: "$ per Transaction (In-Store)", unit: "currency", value: aovValue, prior: aovPrior, change: aovValue !== null && aovPrior ? (aovValue - aovPrior) / aovPrior : null, stores: net.stores, note: pick.length > 1 && net.stores ? `Sales ÷ transactions across ${net.stores} stores` : "" },
    { code: "labor", label: "Labor", unit: "currency", value: labor.value, prior: labor.prior, change: labor.change, stores: labor.stores, note: note(labor.stores) },
  ];
  const lines = pick.map((s) => {
    const n = val(rows, s.number, "net_sales_instore");
    return {
      number: s.number,
      name: s.name,
      net: n?.current_value ?? null,
      prior: n?.prior_value ?? null,
      change: n?.prior_value != null ? (n.pct_change ?? null) : null,
      transactions: val(rows, s.number, "transactions_instore")?.current_value ?? null,
      aov: val(rows, s.number, "aov_instore")?.current_value ?? null,
      laborPct: val(rows, s.number, "labor_pct")?.current_value ?? null,
    };
  });
  const first = rows[0];
  return { cards, lines, selected: pick.length, periodStart: first?.period_start ?? null, periodEnd: first?.period_end ?? null };
}

/* ── Home: month to date per store ─────────────────────────────────────── */

export interface BcsMtdRow {
  as_of: string;
  month_start: string;
  store_number: string;
  metric_code: string;
  value: number;
  days: number;
}
export interface BcsHomeMtd {
  /** The newest day added up (ISO); the month runs from its 1st. */
  asOf: string;
  monthStart: string;
  /** In-store net sales per BCS store number, only for stores with every day of the month so far on file. */
  sales: Record<string, number>;
  synthetic: boolean;
}

/**
 * Month-to-date in-store net sales per store (each store's days added up from the 1st, by loadBcsMonthToDate).
 * A store with a day missing is left out (shown as a dash), never estimated. Null when no store is complete.
 */
export function bcsHomeMtd(rows: BcsMtdRow[], synthetic = false): BcsHomeMtd | null {
  const sales: Record<string, number> = {};
  let asOf: string | null = null;
  let monthStart: string | null = null;
  for (const r of rows) {
    if (r.metric_code !== "net_sales_instore" || !BCS_STORES.some((s) => s.number === r.store_number)) continue;
    const expected = Number(r.as_of.slice(8, 10));
    if (r.days !== expected || !Number.isFinite(Number(r.value))) continue;
    sales[r.store_number] = Number(r.value);
    asOf = r.as_of;
    monthStart = r.month_start;
  }
  return asOf && monthStart ? { asOf, monthStart, sales, synthetic } : null;
}

/* ── Home: period to date per store ────────────────────────────────────── */

export interface BcsHomePtd {
  periodStart: string | null;
  periodEnd: string;
  /** Per BCS store number: in-store net sales, the same period in 2025 (null: pending), and in-store transactions. */
  byStore: Record<string, { sales: number | null; prior: number | null; transactions: number | null }>;
  synthetic: boolean;
}

/** The fiscal period-to-date figures per store, from the newest BCS import. Null when the import has no period figures. */
export function bcsHomePtd(facts: BcsFact[], synthetic = false): BcsHomePtd | null {
  const ptd = facts.filter((f) => f.window === "ptd" && BCS_STORES.some((s) => s.number === f.store_number));
  if (ptd.length === 0) return null;
  const byStore: BcsHomePtd["byStore"] = {};
  for (const f of ptd) {
    const e = (byStore[f.store_number] ??= { sales: null, prior: null, transactions: null });
    if (f.metric_code === "net_sales_instore") {
      e.sales = f.current_value;
      e.prior = f.prior_value;
    } else if (f.metric_code === "transactions_instore") e.transactions = f.current_value;
  }
  return { periodStart: ptd[0].period_start, periodEnd: ptd[0].period_end, byStore, synthetic };
}
