import { createHash } from "node:crypto";
import type { ParsedReport, ParsedSalesTotalsReport, SpaEngagementAllCompanies } from "../parsers";
import { COMP_PARSERS } from "../parsers";

/**
 * Turns a parsed report into the payload of reporting.ingest_report. The database re-validates everything; this keeps
 * what is sent small and inert: only salon identifiers (to match against the map), metric codes, windows and numbers.
 * Manager names, district/region, e-mail addresses and every other text from the file are NOT sent. Text that is sent
 * (salon identifiers, descriptor values) is neutralised so it can never act as a spreadsheet formula.
 */
export interface FileMeta {
  sha256: string;
  messageId: string | null;
  deliveryId: string | null;
  sender: string | null;
  receivedAt: string;
  sizeBytes: number;
}

export class UnmappableReportError extends Error {
  constructor(readonly code: "unknown_summary_group" | "unknown_parser" | "no_period") { super(code); this.name = "UnmappableReportError"; }
}

/** Strips control characters, trims, caps at 120 characters, and defuses a leading = + - @ (spreadsheet formula starters). */
export function neutralizeText(value: string, max = 120): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return /^[=+\-@]/.test(clean) ? `'${clean}`.slice(0, max) : clean;
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const base = (meta: FileMeta, family: string, parserKey: string, version: number, asOf: string, fingerprint: string, warnings: string[]) => ({
  family, parser_key: parserKey, parser_version: String(version), sha256: meta.sha256, message_id: meta.messageId,
  delivery_id: meta.deliveryId, sender: meta.sender, received_at: meta.receivedAt, size_bytes: meta.sizeBytes,
  as_of: asOf, fingerprint, warnings,
});
const warningCodes = (warnings: readonly unknown[]): string[] =>
  [...new Set(warnings.map((w) => (w && typeof w === "object" && "code" in w ? String((w as { code: unknown }).code) : "")).filter((c) => /^[a-z_]{1,60}$/.test(c)))].slice(0, 50);

const COMP_WINDOW: Record<string, string> = {
  [COMP_PARSERS[0].key]: "mtd",
  [COMP_PARSERS[1].key]: "rolling",
  [COMP_PARSERS[2].key]: "ytd",
};

const DESCRIPTOR_KEYS: [keyof ParsedReport["salonPeriodAttributes"][number], string][] = [
  ["company", "company"], ["ownershipGroup", "ownership"], ["dma", "dma"], ["pricingPlan", "pricing_plan"], ["isCompSalon", "comp_flag"],
  ["spaPieces", "spa_pieces"], ["spaInstallDate", "spa_install_date"], ["quintileGroup", "quintile_group"], ["revenueRank", "revenue_rank"],
  ["salonAgeYears", "salon_age"], ["avgClientAge", "avg_client_age"], ["marketConsolidation", "market_consolidation"],
  ["nearestCompetitorDistance", "nearest_competitor_distance"],
];

export function compPayload(report: ParsedReport, meta: FileMeta) {
  const window = COMP_WINDOW[report.parserKey];
  if (!window) throw new UnmappableReportError("unknown_parser");
  if (!report.period?.periodEnd) throw new UnmappableReportError("no_period");
  const rows = report.facts.filter((f) => finite(f.value)).map((f) => ({
    salon_number: f.salonNumber, metric: f.metricCode, basis_year: f.basisYear, window, value: f.value,
  }));
  // A fingerprint of which source column each metric was read from: a moved column changes it (template drift signal).
  const fingerprint = createHash("sha256").update([...new Set(report.facts.map((f) => `${f.metricCode}|${f.basisYear}|${f.sourceColumn}`))].sort().join("\n")).digest("hex");
  // Descriptors (Rank, Quintile ...) ride with the month-to-date sheets: "vs 2024" AND the rolling sheet (Ask Sunny's newer workbook has only the
  // rolling one). Not with YTD (a different period). The handler keeps them on the first payload per date. district/region (a manager's name in the
  // source) are not among the keys.
  const descriptors = window === "ytd" ? [] : report.salonPeriodAttributes.map((attr) => {
    const values: Record<string, string | number | boolean> = {};
    for (const [from, to] of DESCRIPTOR_KEYS) {
      const v = attr[from];
      if (typeof v === "string") { const t = neutralizeText(v, 80); if (t) values[to] = t; }
      else if (finite(v) || typeof v === "boolean") values[to] = v;
    }
    return { salon_number: attr.salonNumber, values };
  }).filter((d) => Object.keys(d.values).length > 0);
  return { ...base(meta, "comp_report", report.parserKey, report.parserVersion, report.period.periodEnd, fingerprint, warningCodes(report.warnings)), rows, descriptors };
}

const SUMMARY_GROUPS: Record<string, string> = { "All Salons": "all_salons", "STC Consolidated": "stc_consolidated", "STC Franchisees": "stc_franchisees" };

export function salesPayload(report: ParsedSalesTotalsReport, meta: FileMeta) {
  const rows: Record<string, unknown>[] = [];
  for (const row of report.summaryRows) {
    const group = SUMMARY_GROUPS[row.scopeLabel];
    if (!group) throw new UnmappableReportError("unknown_summary_group");
    for (const v of row.values) if (finite(v.value)) rows.push({ group, salon_count: row.salonCount, metric: v.metricCode, window: v.window, value: v.value });
  }
  for (const row of report.salonRows) {
    const store = neutralizeText(row.scopeLabel);
    const company = row.company ? neutralizeText(row.company) : null; // the same store name can exist in two companies: the pair is the key
    for (const v of row.values) if (finite(v.value)) rows.push({ store_name: store, company, metric: v.metricCode, window: v.window, value: v.value });
  }
  const fingerprint = createHash("sha256").update(report.diagnostics.measureColumns.map((c) => `${c.code}|${c.daily}|${c.mtd}`).join("\n")).digest("hex");
  return { ...base(meta, "sales_totals", report.parserKey, report.parserVersion, report.reportDate, fingerprint, []), rows, descriptors: [] };
}

export function spaPayload(report: SpaEngagementAllCompanies, meta: FileMeta) {
  const rows: Record<string, unknown>[] = [];
  for (const s of report.salons) {
    const id = s.salonNumber ? { salon_number: s.salonNumber } : { store_name: neutralizeText(s.storeName), company: s.company ? neutralizeText(s.company) : null };
    const put = (metric: string, value: number | null) => { if (finite(value)) rows.push({ ...id, metric, value }); };
    put("spa_sessions", s.spaSessions);
    put("total_unique_tanners", s.totalUniqueTanners);
    put("unique_spa_tanners", s.uniqueSpaTanners);
    put("spa_beds", s.spaBeds);
    if (finite(s.spaSessions) && finite(s.totalUniqueTanners) && s.totalUniqueTanners > 0) put("spa_per_unique_pct", s.spaSessions / s.totalUniqueTanners);
    put("spa_sessions_per_bed", s.reportedSpaSessionsPerBed);
    put("spa_sessions_per_unique_per_bed", s.reportedSpaSessionsPerUniquePerBed);
    put("unique_spa_tanner_pct", s.reportedUniqueSpaTannerPct);
    for (const [code, rank] of Object.entries(s.reportedRanks)) put(code, rank);
  }
  const fingerprint = createHash("sha256").update([...report.sourceSheetNames].sort().join("\n")).digest("hex");
  return { ...base(meta, "spa_engagement", report.parserKey, report.parserVersion, report.period.periodEnd, fingerprint, warningCodes([])), skipped_blank_company: report.skippedBlankCompany, rows, descriptors: [] };
}
