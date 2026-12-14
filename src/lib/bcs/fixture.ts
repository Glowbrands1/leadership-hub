import { BCS_METRICS, BCS_STORES, type BcsFact, type BcsWindow } from "./metrics";

/**
 * SYNTHETIC Buff City Soap figures for browser checks and tests (REPORTING_DATA_SOURCE=fixture; refused on a production deployment).
 * Invented numbers that follow no real store. Year to date has no 2025 figures on purpose, so "pending" is visible; one store
 * (0309) has no 2025 figure in the period either.
 */
export const BCS_FIXTURE_DATES = ["2026-12-12", "2026-11-21"] as const;

const WINDOWS: { window: BcsWindow; start: (end: string) => string; days: number }[] = [
  { window: "day", start: (e) => e, days: 1 },
  { window: "wtd", start: (e) => (e === "2026-12-12" ? "2026-12-07" : "2026-11-16"), days: 6 },
  { window: "ptd", start: (e) => (e === "2026-12-12" ? "2026-11-23" : "2026-10-26"), days: 20 },
  { window: "ytd", start: () => "2025-12-29", days: 330 },
];

export function bcsFixtureFacts(asOf: string): BcsFact[] {
  if (!(BCS_FIXTURE_DATES as readonly string[]).includes(asOf)) return [];
  const out: BcsFact[] = [];
  const priorEnd = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4, 8)}${String(Number(asOf.slice(8)) + 1).padStart(2, "0")}`;
  BCS_STORES.forEach((s, i) => {
    for (const w of WINDOWS) {
      const net = (1_000 + i * 150) * w.days;
      const tx = Math.round(net / 48);
      const hasPrior = w.window !== "ytd" && !(w.window === "ptd" && s.number === "0309");
      const values: Record<string, number> = {
        net_sales_instore: net,
        net_sales_total: net * 1.1,
        transactions_instore: tx,
        aov_instore: net / tx,
        labor: net * 0.15,
        labor_pct: 0.14,
        items_sold: tx * 5,
      };
      for (const m of BCS_METRICS) {
        const v = values[m.code];
        if (v === undefined) continue;
        const prior = hasPrior && m.prior ? Math.round(v * 0.95 * 100) / 100 : null;
        out.push({
          window: w.window,
          source: "summary",
          period_start: w.start(asOf),
          period_end: asOf,
          prior_start: null,
          prior_end: priorEnd,
          store_number: s.number,
          metric_code: m.code,
          current_value: Math.round(v * 100) / 100,
          prior_value: prior,
          pct_change: prior === null ? null : Math.round((v / prior - 1) * 10_000) / 10_000,
        });
      }
    }
  });
  return out;
}
