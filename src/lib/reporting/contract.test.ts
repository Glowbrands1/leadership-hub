// Contract: the metric vocabulary in the reporting migration equals what the vendored parsers can emit, and the
// ingest function's rules match what the parsers produce. A new Sunny metric fails here, not in production.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KNOWN_METRICS_BY_CODE } from "./vendor/sunny@9879bcd/comp-sales/metric-catalogue";
import { SALES_TOTALS_MEASURES, SALES_TOTALS_WINDOWS } from "./vendor/sunny@9879bcd/sales-totals/metric-map";
import { COMP_PARSERS } from "./parsers";
import { SALES_TOTALS_PARSER_KEY } from "./vendor/sunny@9879bcd/sales-totals/parser";
import { SPA_ENGAGEMENT_PARSER_KEY } from "./vendor/sunny@9879bcd/spa-engagement/parser";
import { SPA_ENGAGEMENT_MEASURES, SPA_ENGAGEMENT_RANK_METRICS } from "./vendor/sunny@9879bcd/spa-engagement/metric-map";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const schemaSql = readFileSync(join(MIGRATIONS, "20261120120000_reporting_schema.sql"), "utf8");
const ingestSql = readFileSync(join(MIGRATIONS, "20261120120100_reporting_ingest.sql"), "utf8");

/** family -> code -> unit, read from the migration's `insert into reporting.metrics` list. */
function sqlVocabulary(): Map<string, Map<string, string>> {
  const block = schemaSql.slice(schemaSql.indexOf("insert into reporting.metrics"));
  const body = block.slice(0, block.indexOf(";\n"));
  const out = new Map<string, Map<string, string>>();
  for (const match of body.matchAll(/\('([a-z_]+)', '([a-z0-9_]+)', '[^']*', '([a-z]+)'\)/g)) {
    const [, family, code, unit] = match;
    if (!out.has(family)) out.set(family, new Map());
    out.get(family)!.set(code, unit);
  }
  return out;
}

const unitOf = (unit: string) => unit; // Sunny's unit words are the migration's unit words

describe("metric vocabulary contract", () => {
  const vocabulary = sqlVocabulary();

  it("Comp Report: every code the parsers can emit is in the migration, with the same unit, and nothing extra", () => {
    const sql = vocabulary.get("comp_report")!;
    const parsers = new Map([...KNOWN_METRICS_BY_CODE.values()].map((m) => [m.code, unitOf(m.unit === "currency" ? "currency" : m.unit)]));
    expect([...sql.keys()].sort()).toEqual([...parsers.keys()].sort());
    for (const [code, unit] of parsers) expect(sql.get(code), code).toBe(unit);
    expect(sql.size).toBe(40);
  });

  it("Sales Totals: same codes and units", () => {
    const sql = vocabulary.get("sales_totals")!;
    expect([...sql.keys()].sort()).toEqual(SALES_TOTALS_MEASURES.map((m) => m.code).sort());
    for (const m of SALES_TOTALS_MEASURES) expect(sql.get(m.code), m.code).toBe(m.unit);
  });

  it("Spa Engagement: same codes and units, ranks included", () => {
    const sql = vocabulary.get("spa_engagement")!;
    const expected = new Map<string, string>([
      ...SPA_ENGAGEMENT_MEASURES.map((m) => [m.code, m.unit] as [string, string]),
      ...SPA_ENGAGEMENT_RANK_METRICS.map((m) => [m.code, "rank"] as [string, string]),
    ]);
    expect([...sql.keys()].sort()).toEqual([...expected.keys()].sort());
    for (const [code, unit] of expected) expect(sql.get(code), code).toBe(unit);
  });

  it("families that stay off have no metrics yet", () => {
    expect(vocabulary.has("bed_usage")).toBe(false);
    expect(vocabulary.has("spa_wellness")).toBe(false);
  });

  it("the Sales Totals windows are exactly the ones the fact table allows", () => {
    expect(SALES_TOTALS_WINDOWS.map((w) => w.id).sort()).toEqual(["daily", "mtd"]);
    expect(schemaSql).toMatch(/check \(win in \('daily', 'mtd'\)\)/);
  });

  it("D7: the descriptor allow-list holds no manager-name field (the source's district and region)", () => {
    const list = ingestSql.match(/v_allowed_desc constant text\[\] := array\[([^\]]*)\]/)![1];
    for (const banned of ["district", "region", "manager", "dm", "rm"]) expect(list).not.toContain(`'${banned}'`);
  });

  it("every parser key and version the vendored parsers use is accepted by the ingest function's format rules", () => {
    const keyRule = ingestSql.match(/v_pkey !~ '([^']+)'/)![1];
    const tableRule = schemaSql.match(/parser_key\s+text not null check \(parser_key ~ '([^']+)'\)/)![1];
    expect(keyRule).toBe(tableRule);
    const re = new RegExp(keyRule);
    for (const key of [...COMP_PARSERS.map((p) => p.key), SALES_TOTALS_PARSER_KEY, SPA_ENGAGEMENT_PARSER_KEY]) expect(re.test(key), key).toBe(true);
    expect(/^[0-9A-Za-z._-]{1,20}$/.test(String(COMP_PARSERS[0].version))).toBe(true);
  });
});
