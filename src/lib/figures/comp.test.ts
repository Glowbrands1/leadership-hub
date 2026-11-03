import { describe, expect, it } from "vitest";
import type { CompRow } from "@/lib/reporting/view-model";
import { chainRevenue, directionOf, formatDollarChange, formatPctChange, MEASURE_ORDER, sheetYears, STC_SALON_CODES, storeCompTable } from "./comp";

const row = (code: string, sheet: string, metric: string, year: number | null, value: number, periodEnd = "2026-10-31"): CompRow => ({
  salon_code: code, salon_name: code, company: "Sun Tan City", sheet, period_end: periodEnd, metric_code: metric, basis_year: year, value, received_at: "x",
});
const ytd = (code: string, cur: number | null, prior: number | null, periodEnd?: string) => [
  ...(cur === null ? [] : [row(code, "ytd", "total_revenue", 2026, cur, periodEnd)]),
  ...(prior === null ? [] : [row(code, "ytd", "total_revenue", 2025, prior, periodEnd)]),
];

describe("STC salons", () => {
  it("are the 15 Sun Tan City salon codes Home lists", () => {
    expect(STC_SALON_CODES).toHaveLength(15);
    expect(STC_SALON_CODES).toContain("KS-LAW");
  });
});

describe("chainRevenue", () => {
  it("sums current and prior year over the stores that carry both, and takes the % change from the two sums", () => {
    const rows = [...ytd("KS-LAW", 100, 80), ...ytd("KS-OP", 200, 220), ...ytd("NE-GI", 300, 300)];
    const c = chainRevenue(rows, STC_SALON_CODES);
    expect(c).toMatchObject({ state: "ok", year: 2026, priorYear: 2025, current: 600, prior: 600, change: 0, pct: 0, stores: 3, expected: 15, periodEnd: "2026-10-31" });
  });
  it("leaves a store with only one year out of BOTH sums, so they always cover the same stores", () => {
    const c = chainRevenue([...ytd("KS-LAW", 100, 50), ...ytd("KS-OP", 900, null), ...ytd("NE-GI", null, 700)], STC_SALON_CODES);
    expect(c).toMatchObject({ state: "ok", current: 100, prior: 50, change: 50, pct: 1, stores: 1 });
  });
  it("is not the average of the store percents", () => {
    const c = chainRevenue([...ytd("KS-LAW", 110, 100), ...ytd("KS-OP", 2_000, 1_000)], STC_SALON_CODES);
    // store percents are +10% and +100% (average 55%); the chain is (2110 - 1100) / 1100
    expect(c.state === "ok" && c.pct).toBeCloseTo(1010 / 1100, 10);
  });
  it("uses the newest report date only and ignores salons that are not Sun Tan City, other sheets and other measures", () => {
    const rows = [
      ...ytd("KS-LAW", 100, 80, "2026-09-30"),
      ...ytd("KS-LAW", 120, 90, "2026-10-31"),
      ...ytd("FX-ZZZ", 9_999, 1, "2026-10-31"),
      row("KS-LAW", "rolling", "total_revenue", 2026, 555),
      row("KS-LAW", "ytd", "total_tans", 2026, 777),
    ];
    expect(chainRevenue(rows, STC_SALON_CODES)).toMatchObject({ current: 120, prior: 90, stores: 1, periodEnd: "2026-10-31" });
  });
  it("is honestly unavailable with no rows or no store carrying both years, never zero", () => {
    expect(chainRevenue([], STC_SALON_CODES).state).toBe("unavailable");
    const c = chainRevenue([...ytd("KS-LAW", 100, null)], STC_SALON_CODES);
    expect(c.state).toBe("unavailable");
  });
  it("has no percent when the prior figure is zero", () => {
    expect(chainRevenue([...ytd("KS-LAW", 100, 0)], STC_SALON_CODES)).toMatchObject({ state: "ok", pct: null });
  });
});

describe("change formatting", () => {
  it("always writes the sign, so direction never rests on colour or an arrow alone", () => {
    expect(formatDollarChange(487_573.4)).toBe("+$487,573");
    expect(formatDollarChange(-12_000)).toBe("-$12,000");
    expect(formatDollarChange(0)).toBe("$0");
    expect(formatPctChange(0.0577)).toBe("+5.8%");
    expect(formatPctChange(-0.031)).toBe("-3.1%");
    expect(formatPctChange(0)).toBe("0.0%");
    expect(formatPctChange(null)).toBe("—");
    expect([directionOf(1), directionOf(-1), directionOf(0)]).toEqual(["up", "down", "flat"]);
  });
});

describe("storeCompTable", () => {
  const store = (sheet: string, years: [number, number], periodEnd = "2026-10-31") =>
    MEASURE_ORDER.flatMap((m, i) => [
      row("KS-LAW", sheet, m, years[0], 1000 + i, periodEnd),
      row("KS-LAW", sheet, m, years[1], 900 + i, periodEnd),
      row("KS-LAW", sheet, `${m}_pct_change`, years[1], 0.1 + i / 100, periodEnd),
    ]);
  it("lists Ask Sunny's measures in its order and naming, with this year, the comparison year and the source's own change", () => {
    const t = storeCompTable(store("ytd", [2026, 2025]), "KS-LAW", "ytd", 2026, { rank: 4, quintile: "2" })!;
    expect(t.lines.map((l) => l.code)).toEqual([...MEASURE_ORDER]);
    expect(t.lines.map((l) => l.label)).toEqual(["OTC Revenue", "EFT Revenue", "Total Revenue", "UV Tans", "Sunless Tans", "Spa Sessions", "Unique Tanners", "Total Tans"]);
    expect(t).toMatchObject({ year: 2026, priorYear: 2025, periodEnd: "2026-10-31", rank: 4, quintile: "2" });
    expect(t.lines[2]).toMatchObject({ current: 1002, prior: 902 });
    expect(t.lines[2].change).toBeCloseTo(0.12, 10);
    expect(t.lines[0].unit).toBe("currency");
    expect(t.lines[3].unit).toBe("count");
  });
  it("shows an earlier year as reference only, with nothing to compare it with, and never derives a year the sheet lacks", () => {
    const rows = store("ytd", [2026, 2025]);
    const t = storeCompTable(rows, "KS-LAW", "ytd", 2025, null)!;
    expect(t.priorYear).toBeNull();
    expect(t.lines[0]).toMatchObject({ current: 900, prior: null, change: null });
    expect(storeCompTable(rows, "KS-LAW", "ytd", 2024, null)).toBeNull();
  });
  it("keeps an absent figure null (Unavailable), never zero, and drops measures the store has nothing for", () => {
    const rows = store("ytd", [2026, 2025]).filter((r) => !(r.metric_code === "uv_tans_pct_change") && !r.metric_code.startsWith("spa_sessions"));
    const t = storeCompTable(rows, "KS-LAW", "ytd", 2026, null)!;
    expect(t.lines.find((l) => l.code === "uv_tans")).toMatchObject({ current: 1003, change: null });
    expect(t.lines.some((l) => l.code === "spa_sessions")).toBe(false);
  });
  it("reads the vs-2024 sheet as 2026 against 2024, and is null for a store or sheet with no rows", () => {
    const rows = store("mtd", [2026, 2024], "2026-09-17");
    expect(sheetYears(rows, "mtd")).toEqual([2026, 2024]);
    expect(storeCompTable(rows, "KS-LAW", "mtd", 2026, null)).toMatchObject({ priorYear: 2024, periodEnd: "2026-09-17" });
    expect(storeCompTable(rows, "NE-GI", "mtd", 2026, null)).toBeNull();
    expect(storeCompTable(rows, "KS-LAW", "ytd", 2026, null)).toBeNull();
  });
});
