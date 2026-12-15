import { describe, expect, it } from "vitest";
import { bcsAllStores, bcsRevenueCard, bcsSalesView, bcsStoreTable } from "./figures";
import { bcsFixtureFacts } from "./fixture";
import { BCS_STORES, type BcsFact } from "./metrics";

const f = (store: string, window: BcsFact["window"], metric: string, cur: number | null, prior: number | null, pct: number | null = null): BcsFact => ({
  window, source: "summary", period_start: window === "ytd" ? "2025-12-29" : "2026-11-23", period_end: "2026-12-12", prior_start: null, prior_end: "2025-12-13",
  store_number: store, metric_code: metric, current_value: cur, prior_value: prior, pct_change: pct,
});
const all = (window: BcsFact["window"], cur: (i: number) => number, prior: (i: number) => number | null) => BCS_STORES.map((s, i) => f(s.number, window, "net_sales_instore", cur(i), prior(i), prior(i) === null ? null : 0.1));

describe("BCS revenue card", () => {
  it("adds up all seven stores and leaves 2025 pending when the report has none", () => {
    const card = bcsRevenueCard(all("ytd", (i) => 100 * (i + 1), () => null), "ytd");
    expect(card).toMatchObject({ state: "ok", current: 2800, prior: null, change: null, pct: null, stores: 7, expected: 7, periodStart: "2025-12-29", periodEnd: "2026-12-12", priorYear: 2025 });
  });

  it("compares against 2025 from the two totals (never an average of store percents)", () => {
    const card = bcsRevenueCard(all("ptd", (i) => 110 * (i + 1), (i) => 100 * (i + 1)), "ptd");
    expect(card).toMatchObject({ state: "ok", current: 3080, prior: 2800, change: 280, stores: 7 });
    if (card.state === "ok") expect(card.pct).toBeCloseTo(0.1);
  });

  it("with 2025 for only some stores, compares only those (as the STC card does) and says how many", () => {
    const card = bcsRevenueCard(all("ptd", () => 100, (i) => (i < 5 ? 80 : null)), "ptd");
    expect(card).toMatchObject({ state: "ok", current: 500, prior: 400, stores: 5, expected: 7 });
  });

  it("says when nothing has been imported for the window", () => {
    expect(bcsRevenueCard([], "ytd")).toMatchObject({ state: "unavailable" });
  });

  it("ignores any store that is not one of the seven", () => {
    const card = bcsRevenueCard([...all("ytd", () => 1, () => null), f("0999", "ytd", "net_sales_instore", 1_000_000, null)], "ytd");
    expect(card).toMatchObject({ current: 7, stores: 7 });
  });
});

describe("BCS comp tables", () => {
  const facts = bcsFixtureFacts("2026-12-12");
  it("one store: every measure the report has, 2025 pending where missing", () => {
    const ytd = bcsStoreTable(facts, "0066", "ytd")!;
    expect(ytd).toMatchObject({ year: 2026, priorYear: 2025, periodStart: "2025-12-29", periodEnd: "2026-12-12" });
    expect(ytd.lines.find((l) => l.code === "net_sales_instore")).toMatchObject({ prior: null, change: null });
    const ptd = bcsStoreTable(facts, "0066", "ptd")!;
    expect(ptd.lines.find((l) => l.code === "net_sales_instore")?.prior).not.toBeNull();
    expect(ptd.lines.find((l) => l.code === "labor_pct")).toMatchObject({ prior: null });
  });

  it("all stores: a total only for measures that add up, 2025 only over stores with both years", () => {
    const t = bcsAllStores(facts, "ptd", "net_sales_instore")!;
    expect(t.lines.map((l) => l.number)).toEqual(BCS_STORES.map((s) => s.number));
    expect(t.total).toMatchObject({ stores: 7, priorStores: 6 });
    expect(t.total!.current).toBeCloseTo(t.lines.reduce((a, l) => a + l.current!, 0));
    expect(t.total!.prior).toBeCloseTo(t.lines.filter((l) => l.prior !== null).reduce((a, l) => a + l.prior!, 0));
    expect(bcsAllStores(facts, "ptd", "aov_instore")!.total).toBeNull();
    expect(bcsAllStores(facts, "ytd", "net_sales_instore")!.total).toMatchObject({ prior: null, change: null });
  });
});

describe("BCS sales view", () => {
  it("sums the stores, works $ per transaction as sales ÷ transactions, and leaves 2025 pending unless every store has it", () => {
    const facts = [
      ...all("day", (i) => 100 * (i + 1), (i) => 90 * (i + 1)),
      ...BCS_STORES.map((s, i) => f(s.number, "day", "transactions_instore", 2 * (i + 1), 2 * (i + 1))),
    ];
    const v = bcsSalesView(facts, "day", "all");
    expect(v.cards.find((c) => c.code === "net_sales_instore")).toMatchObject({ value: 2800, prior: 2520, stores: 7 });
    expect(v.cards.find((c) => c.code === "aov_instore")?.value).toBe(50);
    const partial = bcsSalesView([...all("day", () => 100, (i) => (i ? 90 : null))], "day", "all");
    expect(partial.cards.find((c) => c.code === "net_sales_instore")).toMatchObject({ value: 700, prior: null, change: null });
    expect(bcsSalesView(facts, "day", "0067").lines).toHaveLength(1);
  });
});

describe("bcsHomeMtd", () => {
  const row = (store: string, value: number, days: number, metric = "net_sales_instore") => ({ as_of: "2026-12-14", month_start: "2026-12-01", store_number: store, metric_code: metric, value, days });
  it("keeps only stores with every day of the month so far, in-store net sales only", async () => {
    const { bcsHomeMtd } = await import("./figures");
    const r = bcsHomeMtd([row("0066", 500, 14), row("0067", 400, 13), row("0066", 20, 14, "transactions_instore"), row("9999", 1, 14)]);
    expect(r).toEqual({ asOf: "2026-12-14", monthStart: "2026-12-01", sales: { "0066": 500 }, synthetic: false });
  });
  it("is null when no store is complete", async () => {
    const { bcsHomeMtd } = await import("./figures");
    expect(bcsHomeMtd([row("0066", 500, 3)])).toBeNull();
    expect(bcsHomeMtd([])).toBeNull();
  });
});

describe("bcsHomePtd", () => {
  it("reads each store's period sales, 2025 and transactions from the newest import", async () => {
    const { bcsHomePtd } = await import("./figures");
    const r = bcsHomePtd(bcsFixtureFacts("2026-12-12"))!;
    expect(r.periodStart).toBe("2026-11-23");
    expect(r.periodEnd).toBe("2026-12-12");
    expect(Object.keys(r.byStore)).toHaveLength(7);
    expect(r.byStore["0066"].sales).toBe(20_000);
    expect(r.byStore["0309"].prior).toBeNull(); // pending in the fixture
    expect(r.byStore["0066"].transactions).toBeGreaterThan(0);
    expect(bcsHomePtd([])).toBeNull();
  });
});
