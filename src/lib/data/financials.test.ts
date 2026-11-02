import { describe, expect, it } from "vitest";
import { cogsPurchaseTargets, ebitda, kpiTrend, kpis, locationIdsForRegion, revenueTrend, summarize, variancePct } from "./financials";

describe("financials", () => {
  const all = locationIdsForRegion("ALL");

  it("filters locations by region", () => {
    expect(all).toHaveLength(6);
    expect(locationIdsForRegion("NE")).toEqual(["omaha-west", "lincoln-south"]);
  });

  it("region totals add up to the company total", () => {
    const company = summarize("ytd", all).actual.revenue;
    const byRegion = (["NE", "KS", "MO"] as const).reduce((s, r) => s + summarize("ytd", locationIdsForRegion(r)).actual.revenue, 0);
    expect(byRegion).toBeCloseTo(company, 6);
  });

  it("orders periods sensibly", () => {
    const week = summarize("week", all).actual.revenue;
    const mtd = summarize("mtd", all).actual.revenue;
    const ytd = summarize("ytd", all).actual.revenue;
    expect(week).toBeLessThan(mtd);
    expect(mtd).toBeLessThan(ytd);
    expect(summarize("qtd", all)).toEqual(summarize("mtd", all));
  });

  it("derives KPIs from the P&L", () => {
    const s = summarize("mtd", all);
    const k = kpis(s);
    expect(k.ebitda).toBeCloseTo(ebitda(s.actual));
    expect(k.laborPct).toBeCloseTo((s.actual.labor / s.actual.revenue) * 100);
    expect(k.cogsVsTarget).toBeGreaterThan(80);
    expect(k.cogsVsTarget).toBeLessThan(120);
  });

  it("computes variance against budget", () => {
    expect(variancePct(110, 100)).toBeCloseTo(10);
    expect(variancePct(5, 0)).toBe(0);
  });

  it("builds a six-month trend of complete months", () => {
    const trend = revenueTrend(all);
    expect(trend.map((t) => t.month)).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
    expect(trend.every((t) => t.revenue > 0)).toBe(true);
  });

  it("scales COGS targets to a full month", () => {
    for (const c of cogsPurchaseTargets(all)) expect(c.target).toBeGreaterThan(c.actual * 0.8);
  });

  it("kpiTrend lines up with revenueTrend month by month", () => {
    const ids = locationIdsForRegion("ALL");
    const trend = kpiTrend(ids);
    expect(trend.map((t) => t.month)).toEqual(revenueTrend(ids).map((t) => t.month));
    expect(trend.map((t) => t.revenue)).toEqual(revenueTrend(ids).map((t) => t.revenue));
    expect(trend.every((t) => t.laborPct > 0 && t.cogsVsTarget > 0)).toBe(true);
  });
});
