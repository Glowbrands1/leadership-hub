import { LOCATIONS } from "./locations";
import type { RegionFilter } from "../types";

export type PnlLineKey = "revenue" | "cogs" | "labor" | "occupancy" | "marketing" | "other";

export type PnlFigures = Record<PnlLineKey, number>;

export interface MonthRecord {
  locationId: string;
  month: string; // yyyy-mm
  actual: PnlFigures;
  budget: PnlFigures;
  prior: PnlFigures;
}

export const CURRENT_MONTH = "2026-10";
/** Days of the current month covered by month-to-date data (as of Oct 21). */
const MTD_DAYS = 21;
const OCT_DAYS = 31;

export const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];

// Deterministic PRNG so mock figures are stable between builds.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_REVENUE: Record<string, number> = {
  "omaha-west": 128_000,
  "lincoln-south": 96_000,
  "overland-park": 142_000,
  "wichita-east": 104_000,
  "kc-plaza": 151_000,
  springfield: 78_000,
};

const MONTHLY_RENT: Record<string, number> = {
  "omaha-west": 9_400,
  "lincoln-south": 7_150,
  "overland-park": 11_200,
  "wichita-east": 7_800,
  "kc-plaza": 12_600,
  springfield: 5_900,
};

// Tanning is seasonal: spring peak, summer dip.
const SEASONALITY = [1.04, 1.1, 1.18, 1.12, 0.98, 0.88, 0.86, 0.9, 0.96, 1.02];

function round(n: number) {
  return Math.round(n);
}

function buildRecords(): MonthRecord[] {
  const rand = mulberry32(20261021);
  const records: MonthRecord[] = [];
  for (const loc of LOCATIONS) {
    MONTHS.forEach((month, i) => {
      const fraction = month === CURRENT_MONTH ? MTD_DAYS / OCT_DAYS : 1;
      const base = BASE_REVENUE[loc.id] * SEASONALITY[i];
      const revenue = base * (0.94 + rand() * 0.12) * fraction;
      const budgetRevenue = base * 1.02 * fraction;
      const actual: PnlFigures = {
        revenue: round(revenue),
        cogs: round(revenue * (0.104 + rand() * 0.03)),
        labor: round(revenue * (0.235 + rand() * 0.05)),
        occupancy: round(MONTHLY_RENT[loc.id] * 1.18 * fraction),
        marketing: round(revenue * (0.035 + rand() * 0.015)),
        other: round(revenue * (0.055 + rand() * 0.02)),
      };
      const budget: PnlFigures = {
        revenue: round(budgetRevenue),
        cogs: round(budgetRevenue * 0.12),
        labor: round(budgetRevenue * 0.25),
        occupancy: round(MONTHLY_RENT[loc.id] * 1.18 * fraction),
        marketing: round(budgetRevenue * 0.04),
        other: round(budgetRevenue * 0.06),
      };
      const growth = 1.04 + rand() * 0.06;
      const prior: PnlFigures = {
        revenue: round(actual.revenue / growth),
        cogs: round(actual.cogs / (growth - 0.01)),
        labor: round(actual.labor / (growth - 0.02)),
        occupancy: round(actual.occupancy / 1.03),
        marketing: round(actual.marketing / (growth + 0.05)),
        other: round(actual.other / growth),
      };
      records.push({ locationId: loc.id, month, actual, budget, prior });
    });
  }
  return records;
}

export const MONTH_RECORDS: MonthRecord[] = buildRecords();

export type Period = "week" | "mtd" | "lastMonth" | "qtd" | "ytd";

export const PERIOD_LABELS: Record<Period, string> = {
  week: "This week",
  mtd: "Month to date",
  lastMonth: "Last month",
  qtd: "Quarter to date",
  ytd: "Year to date",
};

function monthsForPeriod(period: Period): { months: string[]; scale: number } {
  switch (period) {
    case "week":
      return { months: [CURRENT_MONTH], scale: 7 / MTD_DAYS };
    case "mtd":
    case "qtd": // Q4 began Oct 1, so QTD == MTD as of Oct 21.
      return { months: [CURRENT_MONTH], scale: 1 };
    case "lastMonth":
      return { months: ["2026-09"], scale: 1 };
    case "ytd":
      return { months: MONTHS, scale: 1 };
  }
}

const ZERO: PnlFigures = { revenue: 0, cogs: 0, labor: 0, occupancy: 0, marketing: 0, other: 0 };

function addFigures(a: PnlFigures, b: PnlFigures, scale: number): PnlFigures {
  return {
    revenue: a.revenue + b.revenue * scale,
    cogs: a.cogs + b.cogs * scale,
    labor: a.labor + b.labor * scale,
    occupancy: a.occupancy + b.occupancy * scale,
    marketing: a.marketing + b.marketing * scale,
    other: a.other + b.other * scale,
  };
}

export interface PnlSummary {
  actual: PnlFigures;
  budget: PnlFigures;
  prior: PnlFigures;
}

export function locationIdsForRegion(region: RegionFilter): string[] {
  return LOCATIONS.filter((l) => region === "ALL" || l.region === region).map((l) => l.id);
}

export function summarize(period: Period, locationIds: string[]): PnlSummary {
  const { months, scale } = monthsForPeriod(period);
  const ids = new Set(locationIds);
  let actual = ZERO;
  let budget = ZERO;
  let prior = ZERO;
  for (const r of MONTH_RECORDS) {
    if (!ids.has(r.locationId) || !months.includes(r.month)) continue;
    actual = addFigures(actual, r.actual, scale);
    budget = addFigures(budget, r.budget, scale);
    prior = addFigures(prior, r.prior, scale);
  }
  return { actual, budget, prior };
}

export function grossProfit(f: PnlFigures): number {
  return f.revenue - f.cogs;
}

export function ebitda(f: PnlFigures): number {
  return f.revenue - f.cogs - f.labor - f.occupancy - f.marketing - f.other;
}

export interface Kpis {
  revenue: number;
  ebitda: number;
  /** Actual COGS purchases as a percentage of the purchase target (budget). */
  cogsVsTarget: number;
  /** Labor as a percentage of revenue. */
  laborPct: number;
}

export function kpis(summary: PnlSummary): Kpis {
  const { actual, budget } = summary;
  return {
    revenue: actual.revenue,
    ebitda: ebitda(actual),
    cogsVsTarget: budget.cogs ? (actual.cogs / budget.cogs) * 100 : 0,
    laborPct: actual.revenue ? (actual.labor / actual.revenue) * 100 : 0,
  };
}

/** Variance of actual vs budget, as a percentage of budget. */
export function variancePct(actual: number, budget: number): number {
  return budget ? ((actual - budget) / budget) * 100 : 0;
}

/** Monthly revenue for the last `count` complete months (excludes the partial current month). */
export function revenueTrend(locationIds: string[], count = 6): { month: string; revenue: number }[] {
  const ids = new Set(locationIds);
  const complete = MONTHS.filter((m) => m !== CURRENT_MONTH).slice(-count);
  return complete.map((month) => ({
    month,
    revenue: MONTH_RECORDS.filter((r) => r.month === month && ids.has(r.locationId)).reduce(
      (sum, r) => sum + r.actual.revenue,
      0,
    ),
  }));
}

export function monthLabel(month: string, style: "short" | "long" = "short"): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: style,
    year: style === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  });
}

/** COGS purchases vs monthly target for the current month, per location. */
export function cogsPurchaseTargets(locationIds: string[]) {
  return locationIds.map((id) => {
    const r = MONTH_RECORDS.find((rec) => rec.locationId === id && rec.month === CURRENT_MONTH)!;
    const fullMonthTarget = Math.round((r.budget.cogs * OCT_DAYS) / MTD_DAYS);
    return { locationId: id, actual: r.actual.cogs, target: fullMonthTarget };
  });
}

/** COGS vs target (%) for one location in a period — used in the Home locations table. */
export function locationCogsVsTarget(period: Period, locationId: string): number {
  return kpis(summarize(period, [locationId])).cogsVsTarget;
}

/** Monthly KPIs for the last `count` complete months (oldest first) — feeds KPI sparklines. */
export function kpiTrend(locationIds: string[], count = 6): ({ month: string } & Kpis)[] {
  const ids = new Set(locationIds);
  const complete = MONTHS.filter((m) => m !== CURRENT_MONTH).slice(-count);
  return complete.map((month) => {
    const sum = { actual: ZERO, budget: ZERO, prior: ZERO };
    for (const r of MONTH_RECORDS) {
      if (r.month !== month || !ids.has(r.locationId)) continue;
      sum.actual = addFigures(sum.actual, r.actual, 1);
      sum.budget = addFigures(sum.budget, r.budget, 1);
      sum.prior = addFigures(sum.prior, r.prior, 1);
    }
    return { month, ...kpis(sum) };
  });
}
