import { tool } from "ai";
import { z } from "zod";
import { centralToday } from "./system";
import type { ReportingData } from "../reporting/data.server";
import {
  COMP_SHEETS,
  STALE_AFTER_DAYS,
  TAB_LABEL,
  compStemLabel,
  compStems,
  compTable,
  daysOld,
  formatValue,
  pickCompSheet,
  salesTable,
  type CompRow,
  type CompSheet,
  type SalesRow,
  type Table,
} from "../reporting/view-model";

/**
 * The Leadership Assistant's window onto the REAL Reporting tab (Ask Sunny's Comp Report and Sales Totals emails).
 *
 * It reads through the same loader as the Reporting page (`loadReporting`), which calls the public.reporting_read_* functions AS THE
 * SIGNED-IN PERSON: the database decides who gets rows, REPORTING_SHOW hides it for everyone, and nothing here uses a service key or can
 * write. The loader is injected so this file stays free of server-only imports and can be tested with plain rows.
 */
export type ReportingLoader = (tab: "comp" | "sales", date: string | null) => Promise<ReportingData>;

export interface ReportingInput {
  report: "sales" | "comp";
  date?: string;
  salon?: string;
  compSheet?: CompSheet;
  compMetric?: string;
}

const SHEET_LABEL = Object.fromEntries(COMP_SHEETS.map((s) => [s.value, s.label])) as Record<CompSheet, string>;
const DATES_SHOWN = 12;

/** Case-insensitive match on salon code or name ("Omaha", "STC-012"). No filter keeps every salon. */
function salonFilter(salon?: string) {
  const q = salon?.trim().toLowerCase();
  return (row: { key: string; name: string }) => !q || row.key.toLowerCase() === q || row.name.toLowerCase().includes(q);
}

/** A table as plain labelled values, already formatted, so the model never has to guess units (percents are stored as fractions). */
function rowsOf(table: Table, label: (i: number) => string, keepRow: (r: { key: string; name: string }) => boolean) {
  return table.rows.filter(keepRow).map((r) => {
    const values: Record<string, string> = {};
    r.cells.forEach((v, i) => {
      if (v !== null) values[label(i)] = formatValue(v, table.columns[i].unit);
    });
    return { salon: r.name, salonCode: r.key, company: r.company, values };
  });
}

/** Pure: turns what `loadReporting` returned into the tool result. Exported for tests. */
export function summarizeReporting(input: ReportingInput, data: ReportingData, todayIso: string) {
  const tab = input.report;
  const name = TAB_LABEL[tab];
  const base = `/reporting?tab=${tab}`;
  if (data.state !== "ready") {
    const why = {
      off: "Reporting is switched off on this deployment (REPORTING_SHOW is not on), so no real report figures are available.",
      "no-access": "This person's account does not have access to Reporting. Do not guess the figures.",
      unavailable: "The reporting figures could not be loaded just now. Suggest trying again in a minute.",
    }[data.state];
    return { source: `Reporting · ${name}`, href: base, data: { error: why } };
  }

  const { asOf, dates, receivedAt } = data;
  const href = asOf ? `${base}&date=${asOf}` : base;
  const freshness = asOf
    ? { asOf, receivedAt, daysOld: daysOld(asOf, todayIso), possiblyStale: daysOld(asOf, todayIso) > STALE_AFTER_DAYS[tab] }
    : { asOf: null, receivedAt: null };
  const common = { report: name, ...freshness, otherDatesAvailable: dates.slice(0, DATES_SHOWN), note: "Real figures from Ask Sunny's emailed reports. Values are pre-formatted." };
  const grandTotalNote =
    "Grand Total is the money taken at the salon's register. It does not include members' monthly EFT dues. Include that note whenever you mention Grand Total. Dues are drafted on the 1st outside the register, so Grand Total is well below the Comp Report's total revenue (roughly 30 to 50% of it per salon in October 2026). Call it sales, not total revenue.";
  if (input.date && asOf !== input.date) {
    return { source: `Reporting · ${name}`, href, data: { ...common, error: `No ${name} for ${input.date}. Pick one of otherDatesAvailable.` } };
  }
  if (!asOf || data.rows.length === 0) return { source: `Reporting · ${name}`, href, data: { ...common, error: `No ${name} has arrived yet.` } };
  const keepRow = salonFilter(input.salon);

  if (tab === "sales") {
    const table = salesTable(data.rows as SalesRow[], null);
    const label = (i: number) => `${table.columns[i].label} · ${table.columns[i].sub}`;
    const salons = rowsOf(table, label, keepRow);
    const networkAverages = table.summary.map((s) => {
      const values: Record<string, string> = {};
      s.cells.forEach((v, i) => {
        if (v !== null) values[label(i)] = formatValue(v, table.columns[i].unit);
      });
      return { group: s.label, salonCount: s.salonCount, values };
    });
    return {
      source: `Reporting · Sales Totals, ${asOf}`,
      href,
      data: {
        ...common,
        salons,
        ...(input.salon && salons.length === 0 ? { error: `No salon in this report matches "${input.salon}".` } : {}),
        networkAverages,
        grandTotalNote,
        networkAveragesNote: "networkAverages are PER-SALON AVERAGES across the whole network (e.g. 249 salons), never totals, and not the sum of the salons listed. PPTA is a rate: never add it across salons.",
      },
    };
  }

  const rows = data.rows as CompRow[];
  const sheet = pickCompSheet(rows, input.compSheet ?? null);
  const stems = compStems(sheet, rows).filter((s) => !input.compMetric || s === input.compMetric);
  const metrics = stems.map((stem) => {
    const table = compTable(rows, sheet, stem, null);
    const label = (i: number) => [table.columns[i].label, table.columns[i].sub].filter(Boolean).join(" · ");
    return { metric: compStemLabel(stem), metricCode: stem, salons: rowsOf(table, label, keepRow) };
  });
  return {
    source: `Reporting · Comp Report, ${SHEET_LABEL[sheet]}, period ending ${asOf}`,
    href: `${href}&sheet=${sheet}`,
    data: {
      ...common,
      sheet: SHEET_LABEL[sheet],
      sheetsAvailable: [...new Set(rows.map((r) => r.sheet))],
      metricsAvailable: compStems(sheet, rows),
      metrics,
      ...(input.salon && metrics.every((m) => m.salons.length === 0) ? { error: `No salon in this report matches "${input.salon}".` } : {}),
    },
  };
}

export function makeReportingTool(load: ReportingLoader, today: () => string = () => centralToday()) {
  return tool({
    description:
      "Read the REAL Reporting tab: Ask Sunny's emailed Sun Tan City reports. report='sales' is Sales Totals (previous day and month to date per salon: Grand Total point-of-sale sales, which excludes recurring EFT membership drafts and so is not total revenue, PPTA, Tans, EFTs, New Customers, Sunless Sessions, plus network per-salon averages). report='comp' is the Comp Report (this year vs prior years and % change per salon: revenue, OTC, EFT, UV/sunless tans, spa sessions, unique tanners; sheets mtd, ytd or rolling 3/6/9/12 months). Use this for any question about actual salon sales, revenue, tans, comps or growth. Defaults to the newest report.",
    inputSchema: z.object({
      report: z.enum(["sales", "comp"]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Report date (YYYY-MM-DD). Omit for the newest; the result lists other available dates."),
      salon: z.string().max(80).optional().describe("Salon name or code to narrow to. Omit for all salons."),
      compSheet: z.enum(["mtd", "ytd", "rolling"]).optional().describe("Comp only. Omit for the first sheet that has data."),
      compMetric: z.string().max(60).optional().describe("Comp only: one metric code from metricsAvailable, e.g. total_revenue. Omit for all."),
    }),
    execute: async (input) => summarizeReporting(input, await load(input.report, input.date ?? null), today()),
  });
}
