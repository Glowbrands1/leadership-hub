import { SALES_TOTALS_MEASURES } from "../vendor/sunny@9879bcd/sales-totals/metric-map";

/** Synthetic Sales Totals report: HTML saved as .xls, as the real one arrives. Invented salons and figures only. */

export interface SalesFixtureRow {
  label: string;
  company?: string;
  salonCount?: number;
  values: readonly (readonly [number, number])[];
}

export interface SalesFixtureOptions {
  reportDate?: string; // mm-dd-yyyy as the report writes it
  salonRows?: readonly SalesFixtureRow[];
  scriptBody?: string; // hostile content to prove it is ignored
  omitDateHeading?: boolean;
}

export const SALES_FIXTURE_SUMMARY: readonly SalesFixtureRow[] = [
  { label: "All Salons", salonCount: 12, values: [[811.11, 1622.22], [2.11, 2.12], [121, 242], [1, 2], [3, 6], [11, 22]] },
  { label: "STC Consolidated", salonCount: 5, values: [[711.11, 1422.22], [1.81, 1.82], [131, 262], [1, 2], [3, 6], [13, 26]] },
  { label: "STC Franchisees", salonCount: 7, values: [[871.11, 1742.22], [2.51, 2.52], [111, 222], [1, 2], [3, 6], [10, 20]] },
];

export const SALES_FIXTURE_SALONS: readonly SalesFixtureRow[] = [
  { label: "Fixture Alpha", company: "STC Franchisees", values: [[700.11, 1500.22], [3.11, 3.22], [91, 171], [3, 5], [2, 4], [11, 18]] },
  { label: "Fixture Beta", company: "STC Franchisees", values: [[1011.11, 3222.33], [1.11, 2.22], [251, 491], [1, 4], [1, 3], [31, 55]] },
  { label: "Fixture Gamma", company: "STC Consolidated", values: [[451.11, 499.22], [6.71, 3.91], [46, 95], [1, 1], [1, 2], [3, 7]] },
];

const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (i: number, v: number) => (SALES_TOTALS_MEASURES[i].unit === "currency" ? money(v) : String(v));

function header(reportDate: string, left: readonly [string, string]): string {
  const names = SALES_TOTALS_MEASURES.map((m) => {
    const parts = m.header.split(" ");
    const first = parts.length > 1 ? parts.slice(0, -1).join(" ") : m.header;
    const second = parts.length > 1 ? parts[parts.length - 1] : "";
    return `<th class="header">${first}</th><th class="header">${second}</th>`;
  }).join("");
  const windows = SALES_TOTALS_MEASURES.map(() => `<th>${reportDate}</th><th>MTD</th>`).join("");
  return `<tr><th></th><th></th>${names}</tr>\n<tr><th>${left[0]}</th><th>${left[1]}</th>${windows}</tr>`;
}

const cells = (row: SalesFixtureRow) =>
  SALES_TOTALS_MEASURES.map((_, i) => `<td>${fmt(i, (row.values[i] ?? [0, 0])[0])}</td><td>${fmt(i, (row.values[i] ?? [0, 0])[1])}</td>`).join("");

export function salesFixtureHtml(options: SalesFixtureOptions = {}): string {
  const date = options.reportDate ?? "09-02-2026";
  const salons = options.salonRows ?? SALES_FIXTURE_SALONS;
  const heading = options.omitDateHeading ? "" : `<h3>Sales Totals for ${date}</h3>`;
  const summary = [header(date, ["Averages", "Salon Counts"]),
    ...SALES_FIXTURE_SUMMARY.map((r) => `<tr><td>${r.label}</td><td>${r.salonCount}</td>${cells(r)}</tr>`)].join("\n");
  const block = [header(date, ["Company", "Salon"]),
    ...salons.map((r) => `<tr><td>${r.company ?? ""}</td><td>${r.label}</td>${cells(r)}</tr>`)].join("\n");
  return `<html><title>Sales Totals</title><div align='center'>
<script type="text/javascript">${options.scriptBody ?? ""}</script>
<style type="text/css">table { border-collapse: collapse; }</style>
<form action="/x" method='POST'>${heading}
<table cellspacing=1 cellpadding=2>
<tr><td colspan=14>Note: fixture only.</td></tr>
${summary}
${block}
</table></form></div></html>`;
}

export const salesFixtureBytes = (options: SalesFixtureOptions = {}) => new TextEncoder().encode(salesFixtureHtml(options));
