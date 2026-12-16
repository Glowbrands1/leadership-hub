import { tool } from "ai";
import { z } from "zod";

import { DEFAULT_ASK_BUBBLES_URL } from "../app-links";
import type { ToolResult } from "./app-tools";

/**
 * The Leadership Assistant's window onto ASK BUBBLES' REPORTS (the owner, 16 Dec 2026: "bubble ai meeting etc all bubble
 * ai and leadership hub ai to be able to read bubble reporting all of it").
 *
 * Buff City Soap's Reports > Store Performance lives in Ask Bubbles. This reads it live through Ask Bubbles' signed
 * `/api/partner/hub-reports` (`lib/partner/app-reports.server.ts`): exactly what Ask Bubbles' own chat gets from its
 * read_store_performance, for every store — sales, labor and production for any window, plus the BCS nightly run's
 * data status. Only Hub admins and reporting viewers may read it (the Financials rule); the loader checks that before
 * it signs anything. The loader is injected so this file stays free of server-only imports.
 */
export interface BubblesReportsInput {
  tab?: "sales" | "labor" | "production";
  window?: "day" | "wtd" | "ptd" | "ytd" | "week";
  week?: string;
  store?: string;
  district?: string;
  date?: string;
  question?: string;
}

export type BubblesReportsLoader = (input: BubblesReportsInput) => Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; reason: string }>;

const SOURCE = "Ask Bubbles · Store Performance";
const HREF = `${DEFAULT_ASK_BUBBLES_URL}/reports`;

export function makeBubblesReportsTool(load: BubblesReportsLoader) {
  return tool({
    description:
      "Read Buff City Soap's Reports > Store Performance live from Ask Bubbles (every BCS store, from Buff City Soap's own files and Woven). tab sales (default): in-store, SFS, BOPIS and total net sales against the same days last year, transactions, average ticket, labor %, strongest and weakest stores, each fiscal period's sales. tab labor: scheduled hours against last year, sales per scheduled hour, hours worked, Woven's Labor Plan and Actual % of Plan. tab production: waste, production, units, on hand, par and par value. window: day, wtd, ptd (default), ytd, or week (one complete fiscal week, with week = its Monday as YYYY-MM-DD). Also returns data_status: the BCS reporting server's nightly run (PASS/FAIL, each step). Use it for any question about Buff City Soap / BCS store sales, labor, waste, par or the nightly BCS run. For Sun Tan City salons use getSalonReports instead.",
    inputSchema: z.object({
      tab: z.enum(["sales", "labor", "production"]).optional().describe("sales (default), labor (hours, sales per hour, Labor Plan) or production (waste, production, par)."),
      window: z.enum(["day", "wtd", "ptd", "ytd", "week"]).optional().describe("Latest day, week to date, period to date (default), year to date, or one complete fiscal week (with week)."),
      week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("With window week: the Monday the fiscal week starts on (YYYY-MM-DD). Omit for the latest complete week."),
      store: z.string().max(80).optional().describe("One BCS store (number or name, e.g. Bellevue, Omaha Dodge). Omit for all stores."),
      district: z.string().max(80).optional().describe("One district, if named."),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("An earlier report date (YYYY-MM-DD), only when asked. Omit for the latest."),
    }),
    execute: async (input): Promise<ToolResult> => {
      const res = await load(input);
      if (!res.ok) return { source: SOURCE, href: HREF, data: { error: res.reason } };
      return {
        source: SOURCE,
        href: HREF,
        data: {
          ...res.result,
          note: "Live from Ask Bubbles' Reports > Store Performance (Buff City Soap). Give only figures written here, with the store and window each is for. A figure marked pending is pending: say so, never estimate it.",
        },
      };
    },
  });
}
