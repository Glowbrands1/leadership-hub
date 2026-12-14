import { asDateIso, asNumber, asText } from "@/lib/reporting/vendor/sunny@9879bcd/cells";
import type { SheetView, WorkbookView } from "@/lib/reporting/vendor/sunny@9879bcd/workbook";
import { normalizeCellText } from "@/lib/reporting/vendor/sunny@9879bcd/workbook";
import { bcsStoreByName, bcsStoreByNumber, type BcsFact, type BcsMetricCode, type BcsWindow } from "./metrics";

/**
 * Reads the Buff City Soap workbooks: "BCS Daily Summary" (sheets Daily, WTD, PTD, YTD) and "BCS Consolidated" (sheets
 * "DailySummary Daily", "DailySummary PTD" and the row-per-store-day "Daily Data"). Pure: no database, no network.
 *
 *  - Columns are found by their header text (the group row "Net Sales", "Labor", ... and the row under it: "In-Store", 2025,
 *    "% Var" ...), never by a fixed letter, so a newer file with the same headers reads the same even if a column moves.
 *  - Only the seven stores in BCS_STORES are kept. Any other store row is left out and its name returned in `skipped`.
 *  - A cell that is not a number ("No 2025 data", "No SFS feed", blank) stays null. Nothing is worked out or filled in:
 *    a missing 2025 figure is stored as null and shown as pending.
 */
export interface BcsParsed {
  /** The newest "through" date in the file. */
  asOf: string;
  facts: BcsFact[];
  /** Store names (or numbers) in the file that are not one of the seven, each once. */
  skipped: string[];
  /** The sheets read, with the window and through date each gave. */
  sheets: { name: string; window: BcsWindow; periodEnd: string; stores: number }[];
}
export type BcsParseResult = { ok: true; parsed: BcsParsed } | { ok: false; reason: string };

const lower = (t: string) => normalizeCellText(t).toLowerCase();
const text = (s: SheetView, r: number, c: number) => asText(s.cell(r, c)) ?? "";

/* ── Summary sheets (Daily / WTD / PTD / YTD) ─────────────────────────────────────────────────────────── */

/** "Daily" / "DailySummary Daily" → day; "...WTD" → wtd; "...PTD" → ptd; "...YTD" → ytd. The header check decides the rest. */
function windowOfSheet(name: string): BcsWindow | null {
  const last = lower(name).split(" ").pop() ?? "";
  return last === "daily" ? "day" : last === "wtd" ? "wtd" : last === "ptd" ? "ptd" : last === "ytd" ? "ytd" : null;
}

interface Dates {
  start: string | null;
  end: string | null;
  priorStart: string | null;
  priorEnd: string | null;
}

/** The dates in the top-left block: "Date TY:", "PTD Starting TY:" / "Through", "YTD TY through:", "* YTD TY starts 12/29/2025" ... */
function readDates(s: SheetView): Dates {
  const d: Dates = { start: null, end: null, priorStart: null, priorEnd: null };
  let after: "ty" | "ly" | null = null;
  for (let r = 1; r <= 6; r++) {
    for (let c = 1; c <= 4; c++) {
      const label = lower(text(s, r, c));
      if (!label) continue;
      const next = asDateIso(s.cell(r, c + 1));
      const inline = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(label);
      const inlineIso = inline ? asDateIso({ kind: "text", text: inline[1], number: null, date: null }) : null;
      if (/^date ty/.test(label)) {
        d.end = next;
        d.start = next;
      } else if (/^date ly/.test(label)) {
        d.priorEnd = next;
        d.priorStart = next;
      } else if (/starting ty/.test(label)) {
        d.start = next;
        after = "ty";
      } else if (/starting ly/.test(label)) {
        d.priorStart = next;
        after = "ly";
      } else if (/^through/.test(label) && after !== null) {
        if (after === "ty") d.end = next;
        else d.priorEnd = next;
        after = null;
      } else if (/ty through/.test(label)) d.end = next;
      else if (/ly through/.test(label)) d.priorEnd = next;
      else if (/ty starts/.test(label)) d.start = inlineIso;
      else if (/ly starts/.test(label)) d.priorStart = inlineIso;
      else continue;
      break;
    }
  }
  return d;
}

type Slot = { metric: BcsMetricCode; part: "current" | "prior" | "pct" };

/** Which measure a group header means, and which of its sub-columns carry a value. */
const GROUPS: { match: RegExp; metric: BcsMetricCode; instore?: { total?: BcsMetricCode; sfs?: BcsMetricCode; bopis?: BcsMetricCode }; extra?: { header: RegExp; metric: BcsMetricCode }[] }[] = [
  { match: /^net sales$/, metric: "net_sales_instore", instore: { total: "net_sales_total", sfs: "net_sales_sfs", bopis: "net_sales_bopis" } },
  { match: /^labor$/, metric: "labor", extra: [{ header: /^labor %$/, metric: "labor_pct" }] },
  { match: /^# of transactions$/, metric: "transactions_instore", instore: { total: "transactions_total" } },
  { match: /^total \$ per transaction$/, metric: "aov_instore", instore: { total: "aov_total" } },
  { match: /^# items sold$/, metric: "items_sold" },
  { match: /^average \$ per item$/, metric: "avg_per_item" },
  { match: /^items per trans\.?$/, metric: "items_per_transaction" },
  { match: /^add-on sales$/, metric: "addon_sales" },
  { match: /^add-on \$ per transaction$/, metric: "addon_per_transaction" },
  { match: /^laundry sales$/, metric: "laundry_sales" },
  { match: /^laundry rev %$/, metric: "laundry_pct" },
  { match: /^laundry sales per transaction$/, metric: "laundry_per_transaction" },
];

/** Finds the header row (a "Net Sales" group over an "In-Store" column) and maps every recognised column to a measure. */
function readHeader(s: SheetView, fallbackYear: number): { row: number; slots: Map<number, Slot>; location: number } | null {
  const maxCol = Math.min(s.columnCount, 200);
  for (let r = 2; r <= Math.min(s.rowCount, 80); r++) {
    let netCol = 0;
    for (let c = 1; c <= maxCol; c++) if (lower(text(s, r - 1, c)) === "net sales" && lower(text(s, r, c)) === "in-store") netCol = c;
    if (!netCol) continue;
    // The store-name column: the last "Location" header left of the figures (the Consolidated pack also repeats it in column B).
    let location = 0;
    for (let c = 1; c < netCol; c++) if (lower(text(s, r, c)) === "location") location = c;
    if (!location) continue;
    // This year: the newest year written in the header row (Labor carries 2026 and 2025); the through date's year if only one is written.
    const years = new Set<number>();
    for (let c = netCol; c <= maxCol; c++) {
      const cell = s.cell(r, c);
      if (cell.kind === "number" && Number.isInteger(cell.number) && cell.number! >= 2000 && cell.number! <= 2100) years.add(cell.number!);
    }
    const year = years.size >= 2 ? Math.max(...years) : fallbackYear;
    const slots = new Map<number, Slot>();
    let group: (typeof GROUPS)[number] | null = null;
    for (let c = netCol; c <= maxCol; c++) {
      const g = lower(text(s, r - 1, c));
      if (g) group = GROUPS.find((x) => x.match.test(g)) ?? null;
      if (!group) continue;
      const cell = s.cell(r, c);
      const h = lower(cell.kind === "number" ? String(cell.number) : text(s, r, c));
      const y = /^\d{4}$/.test(h) ? Number(h) : null;
      let slot: Slot | null = null;
      if (y === year) slot = { metric: group.metric, part: "current" };
      else if (y !== null && y < year) slot = { metric: group.metric, part: "prior" };
      else if (h === "in-store") slot = { metric: group.metric, part: "current" };
      else if (/% (var|change)$/.test(h)) slot = { metric: group.metric, part: "pct" };
      else if (h === "total" && group.instore?.total) slot = { metric: group.instore.total, part: "current" };
      else if (h === "sfs" && group.instore?.sfs) slot = { metric: group.instore.sfs, part: "current" };
      else if (h === "bopis" && group.instore?.bopis) slot = { metric: group.instore.bopis, part: "current" };
      else {
        const extra = group.extra?.find((e) => e.header.test(h));
        if (extra) slot = { metric: extra.metric, part: "current" };
      }
      if (slot) slots.set(c, slot);
    }
    return { row: r, slots, location };
  }
  return null;
}

function readSummary(s: SheetView, window: BcsWindow, skipped: Set<string>): { facts: BcsFact[]; periodEnd: string; stores: number } | { error: string } {
  const d = readDates(s);
  if (!d.end) return { error: `The sheet "${s.name}" has no "through" date.` };
  const header = readHeader(s, Number(d.end.slice(0, 4)));
  if (!header) return { error: `The sheet "${s.name}" does not have the Daily Summary columns.` };
  const facts: BcsFact[] = [];
  const seen = new Set<string>();
  for (let r = header.row + 1; r <= s.rowCount; r++) {
    const name = text(s, r, header.location) || text(s, r, 2);
    if (!name) continue;
    const store = bcsStoreByName(name);
    const values = new Map<BcsMetricCode, { current: number | null; prior: number | null; pct: number | null }>();
    for (const [c, slot] of header.slots) {
      const v = asNumber(s.cell(r, c));
      const e = values.get(slot.metric) ?? { current: null, prior: null, pct: null };
      e[slot.part] = v;
      values.set(slot.metric, e);
    }
    const hasFigures = [...values.values()].some((v) => v.current !== null || v.prior !== null);
    if (!hasFigures) continue;
    if (!store) {
      skipped.add(name);
      continue;
    }
    if (seen.has(store)) return { error: `The sheet "${s.name}" lists the store ${name} twice.` };
    seen.add(store);
    for (const [metric, v] of values) {
      if (v.current === null && v.prior === null) continue;
      facts.push({
        window,
        source: "summary",
        period_start: d.start,
        period_end: d.end,
        prior_start: d.priorStart,
        prior_end: d.priorEnd,
        store_number: store,
        metric_code: metric,
        current_value: v.current,
        prior_value: v.prior,
        // A change is only meaningful against a 2025 figure; without one it stays pending too.
        pct_change: v.prior === null ? null : v.pct,
      });
    }
  }
  return { facts, periodEnd: d.end, stores: seen.size };
}

/* ── The Consolidated pack's "Daily Data" sheet (one row per store per day, 2026 only) ─────────────────── */

const DAILY_COLUMNS: Record<string, BcsMetricCode> = {
  ss_net_sales: "net_sales_instore",
  ss_orders: "transactions_instore",
  lab_wage: "labor",
  aov_instore: "aov_instore",
};

function readDailyData(s: SheetView, skipped: Set<string>): { facts: BcsFact[]; periodEnd: string | null; stores: number } | { error: string } {
  const col = new Map<string, number>();
  for (let c = 1; c <= Math.min(s.columnCount, 300); c++) {
    const h = lower(text(s, 1, c));
    if (h && !col.has(h)) col.set(h, c);
  }
  const dateCol = col.get("date"), storeCol = col.get("store"), nameCol = col.get("store_name");
  if (!dateCol || !storeCol || !col.has("ss_net_sales")) return { error: `The sheet "${s.name}" does not have the Daily Data columns.` };
  const facts: BcsFact[] = [];
  const seen = new Set<string>();
  const stores = new Set<string>();
  let end: string | null = null;
  for (let r = 2; r <= s.rowCount; r++) {
    const date = asDateIso(s.cell(r, dateCol));
    const cell = s.cell(r, storeCol);
    const raw = cell.kind === "number" ? String(cell.number) : text(s, r, storeCol);
    if (!date || !raw) continue;
    const store = bcsStoreByNumber(raw);
    if (!store) {
      skipped.add(`${raw}${nameCol ? ` ${text(s, r, nameCol)}` : ""}`.trim());
      continue;
    }
    const key = `${date}|${store}`;
    if (seen.has(key)) return { error: `The sheet "${s.name}" lists store ${store} twice on ${date}.` };
    seen.add(key);
    stores.add(store);
    if (!end || date > end) end = date;
    for (const [header, metric] of Object.entries(DAILY_COLUMNS)) {
      const c = col.get(header);
      const v = c ? asNumber(s.cell(r, c)) : null;
      if (v === null) continue;
      facts.push({ window: "day", source: "daily_data", period_start: date, period_end: date, prior_start: null, prior_end: null, store_number: store, metric_code: metric, current_value: v, prior_value: null, pct_change: null });
    }
  }
  return { facts, periodEnd: end, stores: stores.size };
}

/* ── The workbook ───────────────────────────────────────────────────────────────────────────────────────── */

export function parseBcsWorkbook(wb: WorkbookView): BcsParseResult {
  const skipped = new Set<string>();
  const facts: BcsFact[] = [];
  const sheets: BcsParsed["sheets"] = [];
  const windowsDone = new Set<BcsWindow>();
  for (const name of wb.sheetNames) {
    const s = wb.sheet(name);
    if (!s) continue;
    if (lower(name) === "daily data") {
      const res = readDailyData(s, skipped);
      if ("error" in res) return { ok: false, reason: res.error };
      if (res.facts.length && res.periodEnd) {
        facts.push(...res.facts);
        sheets.push({ name, window: "day", periodEnd: res.periodEnd, stores: res.stores });
      }
      continue;
    }
    const window = windowOfSheet(name);
    if (!window || windowsDone.has(window)) continue;
    // Only a sheet with the Daily Summary header is read (the Consolidated pack also has KPI sheets whose names end in Daily / PTD).
    const probe = readDates(s);
    if (!probe.end || !readHeader(s, Number(probe.end.slice(0, 4)))) continue;
    const res = readSummary(s, window, skipped);
    if ("error" in res) return { ok: false, reason: res.error };
    if (!res.facts.length) continue;
    windowsDone.add(window);
    facts.push(...res.facts);
    sheets.push({ name, window, periodEnd: res.periodEnd, stores: res.stores });
  }
  if (!facts.length) return { ok: false, reason: "No BCS Daily Summary or Consolidated figures for the seven stores were found in this file." };
  const summaryEnds = sheets.filter((x) => x.name.toLowerCase() !== "daily data").map((x) => x.periodEnd);
  const asOf = (summaryEnds.length ? summaryEnds : sheets.map((x) => x.periodEnd)).sort().pop()!;
  return { ok: true, parsed: { asOf, facts, skipped: [...skipped].sort(), sheets } };
}
