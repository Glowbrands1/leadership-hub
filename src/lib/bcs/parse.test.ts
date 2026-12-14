// @vitest-environment node
import { describe, expect, it } from "vitest";
import { inspectXlsxArchive } from "@/lib/reporting/inbound/zip-guard";
import { parseBcsWorkbook } from "./parse";
import { bcsTestWorkbook } from "./test-workbook";
import { readBcsWorkbook } from "./workbook";

const parse = async (opts: Parameters<typeof bcsTestWorkbook>[0]) => {
  const bytes = await bcsTestWorkbook(opts);
  expect(inspectXlsxArchive(bytes).ok).toBe(true);
  const res = parseBcsWorkbook(await readBcsWorkbook(bytes));
  if (!res.ok) throw new Error(res.reason);
  return res.parsed;
};
const fact = (facts: Awaited<ReturnType<typeof parse>>["facts"], w: string, store: string, metric: string, source = "summary", end = "2026-12-12") =>
  facts.find((f) => f.window === w && f.store_number === store && f.metric_code === metric && f.source === source && f.period_end === end);

describe("parseBcsWorkbook (Daily Summary layout)", () => {
  it("reads Daily, PTD and YTD by header text, with their dates", async () => {
    const p = await parse({});
    expect(p.asOf).toBe("2026-12-12");
    expect(p.sheets.map((s) => [s.name, s.window, s.stores])).toEqual([["Daily", "day", 7], ["PTD", "ptd", 7], ["YTD", "ytd", 7]]);
    expect(fact(p.facts, "ptd", "0067", "net_sales_instore")).toMatchObject({ period_start: "2026-11-23", period_end: "2026-12-12", prior_start: "2025-11-24", prior_end: "2025-12-13", current_value: 1000, prior_value: 900, pct_change: 0.1111 });
    expect(fact(p.facts, "ytd", "0067", "net_sales_instore")).toMatchObject({ period_start: "2025-12-29", prior_start: "2024-12-30", prior_end: "2025-12-13", current_value: 10000 });
    expect(fact(p.facts, "day", "0067", "net_sales_instore")).toMatchObject({ period_start: "2026-12-12", prior_end: "2025-12-13", current_value: 100, prior_value: 90 });
    // Labor: the 2026 column is this year, 2025 the comparison; Labor % has no 2025 column.
    expect(fact(p.facts, "ptd", "0066", "labor")).toMatchObject({ current_value: 300, prior_value: 280 });
    expect(fact(p.facts, "ptd", "0066", "labor_pct")).toMatchObject({ current_value: 0.15, prior_value: null });
    // A formula cell gives its cached result.
    expect(fact(p.facts, "ptd", "0066", "net_sales_total")?.current_value).toBe(2000);
  });

  it("keeps a missing 2025 figure missing (pending), never zero", async () => {
    const p = await parse({});
    const ytd = fact(p.facts, "ytd", "0309", "net_sales_instore");
    expect(ytd).toMatchObject({ current_value: 70000, prior_value: null, pct_change: null });
    expect(fact(p.facts, "ytd", "0309", "net_sales_sfs")).toBeUndefined();
    expect(fact(p.facts, "ytd", "0309", "labor")).toMatchObject({ prior_value: null });
  });

  it("keeps only the seven stores and lists any other", async () => {
    const p = await parse({ extraStore: true, dailyData: true });
    expect(new Set(p.facts.map((f) => f.store_number))).toEqual(new Set(["0066", "0067", "0219", "0225", "0236", "0264", "0309"]));
    expect(p.skipped).toEqual(["0999 NE Elsewhere", "NE Elsewhere"]);
    // The totals block above the header is never a store.
    expect(p.facts.some((f) => f.current_value === 99999)).toBe(false);
  });

  it("reads the Consolidated pack's Daily Data: one day per row, 2026 only", async () => {
    const p = await parse({ dailyData: true, summaries: false });
    expect(p.asOf).toBe("2026-12-12");
    expect(fact(p.facts, "day", "0067", "net_sales_instore", "daily_data", "2026-12-11")).toMatchObject({ current_value: 107, prior_value: null, period_start: "2026-12-11" });
    expect(fact(p.facts, "day", "0066", "labor", "daily_data")).toMatchObject({ current_value: 30 });
  });

  it("refuses a workbook with no BCS figures", async () => {
    const bytes = await bcsTestWorkbook({ summaries: false });
    expect(parseBcsWorkbook(await readBcsWorkbook(bytes))).toMatchObject({ ok: false });
  });
});
