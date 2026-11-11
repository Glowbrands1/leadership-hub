import { describe, expect, it } from "vitest";
import { STC_SALONS } from "./comp";
import { fixtureSales } from "./fixture";
import { salesView } from "./sales";

describe("salesView (Ask Sunny's Sales Totals view)", () => {
  const rows = fixtureSales("2026-11-02");

  it("sums the sum-type measures across the selected salons and weights PPTA by tans (never a plain mean)", () => {
    const v = salesView(rows, "mtd", "all", "all_salons", "grand_total");
    const gt = v.cards.find((c) => c.code === "grand_total")!;
    const expected = STC_SALONS.reduce((a, _s, i) => a + (600 + i * 14) * 2, 0);
    expect(gt.value).toBeCloseTo(expected, 5);
    expect(gt.salons).toBe(15);
    const ppta = v.cards.find((c) => c.code === "ppta")!;
    const plainMean = STC_SALONS.reduce((a, _s, i) => a + (1.4 + i * 14 + 1) * 2, 0) / 15;
    expect(ppta.kind).toBe("ppta");
    expect(ppta.value).not.toBeCloseTo(plainMean, 3);
  });

  it("one salon shows only its own figures; the chain scope supplies the report's own per-salon average with its salon count", () => {
    const v = salesView(rows, "daily", STC_SALONS[0].code, "stc_franchisees", "tans");
    expect(v.selected).toBe(1);
    expect(v.lines).toHaveLength(1);
    expect(v.cards.find((c) => c.code === "tans")!.chain).toEqual({ value: 20, salons: 151 });
  });

  it("ranks the chosen measure highest first and keeps an absent figure absent (never zero)", () => {
    const trimmed = rows.filter((r) => !(r.salon_code === STC_SALONS[3].code && r.metric_code === "tans"));
    const v = salesView(trimmed, "mtd", "all", "all_salons", "tans");
    expect(v.lines[0].value).toBeGreaterThan(v.lines[1].value!);
    expect(v.lines[v.lines.length - 1].value).toBeNull();
    expect(v.cards.find((c) => c.code === "tans")!.salons).toBe(14);
  });
});
