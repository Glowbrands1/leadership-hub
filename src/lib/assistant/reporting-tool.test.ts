/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are asserted structurally in tests */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_DATES, FIXTURE_STATUS, fixtureComp, fixtureSales } from "../reporting/fixture-data";
import type { ReportingData } from "../reporting/data.server";
import { makeReportingTool, summarizeReporting } from "./reporting-tool";

const ready = (tab: "comp" | "sales", asOf = tab === "comp" ? "2026-10-31" : "2026-11-01"): ReportingData => ({
  state: "ready",
  status: FIXTURE_STATUS,
  dates: tab === "comp" ? FIXTURE_DATES.comp_report : FIXTURE_DATES.sales_totals,
  asOf,
  rows: tab === "comp" ? fixtureComp() : fixtureSales(asOf),
  rejections: [],
  receivedAt: "2026-11-02T13:05:00Z",
});

describe("getSalonReports (real Reporting tab)", () => {
  it("sales: every salon with formatted daily and MTD values, plus network averages labelled as averages", () => {
    const r = summarizeReporting({ report: "sales" }, ready("sales"), "2026-11-02");
    expect(r.source).toBe("Reporting · Sales Totals, 2026-11-01");
    expect(r.href).toBe("/reporting?tab=sales&date=2026-11-01");
    const d = r.data as any;
    expect(d.salons.length).toBeGreaterThan(0);
    expect(d.salons[0].values["Grand Total · Month to Date"]).toMatch(/^\$/);
    expect(d.networkAveragesNote).toMatch(/PER-SALON AVERAGES/);
    expect(d.possiblyStale).toBe(false);
  });

  it("salon filter narrows by name or code, and says so when nothing matches", () => {
    const one = summarizeReporting({ report: "sales", salon: "beta" }, ready("sales"), "2026-11-02").data as any;
    expect(one.salons.map((s: any) => s.salonCode)).toEqual(["FX-BET"]);
    const none = summarizeReporting({ report: "sales", salon: "Atlantis" }, ready("sales"), "2026-11-02").data as any;
    expect(none.error).toMatch(/No salon/);
  });

  it("comp: picks the first sheet with data, years and % change, percents as percents", () => {
    const r = summarizeReporting({ report: "comp", compMetric: "total_revenue" }, ready("comp"), "2026-11-02");
    expect(r.source).toBe("Reporting · Comp Report, Month to date, period ending 2026-10-31");
    expect(r.href).toBe("/reporting?tab=comp&date=2026-10-31&sheet=mtd");
    const d = r.data as any;
    expect(d.metrics).toHaveLength(1);
    const values = d.metrics[0].salons[0].values;
    expect(values["2026"]).toMatch(/^\$/);
    expect(values["% change vs 2024"]).toMatch(/%$/);
  });

  it("comp rolling sheet", () => {
    const d = summarizeReporting({ report: "comp", compSheet: "rolling" }, ready("comp"), "2026-11-02").data as any;
    expect(d.sheet).toMatch(/Rolling/);
    expect(Object.keys(d.metrics[0].salons[0].values)).toContain("Last 12 months · % change");
  });

  it("never invents figures when Reporting is off, not allowed or down", () => {
    for (const state of ["off", "no-access", "unavailable"] as const) {
      const d = summarizeReporting({ report: "sales" }, { state } as ReportingData, "2026-11-02").data as any;
      expect(d.error).toBeTruthy();
      expect(d.salons).toBeUndefined();
    }
  });

  it("a date that has no report is reported, not silently swapped", () => {
    const d = summarizeReporting({ report: "sales", date: "2020-01-01" }, ready("sales"), "2026-11-02").data as any;
    expect(d.error).toMatch(/No Sales Totals for 2020-01-01/);
  });

  it("flags an old report", () => {
    const d = summarizeReporting({ report: "sales" }, ready("sales"), "2026-11-20").data as any;
    expect(d.possiblyStale).toBe(true);
  });

  it("the tool passes the report and date straight to the loader", async () => {
    const calls: unknown[] = [];
    const t = makeReportingTool(async (tab, date) => (calls.push([tab, date]), ready(tab)), () => "2026-11-02");
    const r = await (t.execute as any)({ report: "comp", date: "2026-10-31" }, { toolCallId: "t", messages: [] });
    expect(calls).toEqual([["comp", "2026-10-31"]]);
    expect(r.source).toMatch(/Comp Report/);
  });

  it("is read-only: no writes, no service key, no direct database or network calls", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/assistant/reporting-tool.ts"), "utf8");
    expect(src).not.toMatch(/\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|fetch\(|SERVICE_ROLE|service_role|createClient/);
  });
});
