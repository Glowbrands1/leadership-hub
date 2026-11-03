// The backfill SQL (docs/reporting-backfill-from-sunny.sql) must agree with the reviewed migrations, the approved salon list and the
// parsers' sheet keys, so it cannot drift from what the hub accepts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMP_PARSERS } from "./parsers";

const root = process.cwd();
const backfill = readFileSync(join(root, "docs/reporting-backfill-from-sunny.sql"), "utf8");
const schema = readFileSync(join(root, "supabase/migrations/20261120120000_reporting_schema.sql"), "utf8");
const seed = readFileSync(join(root, "docs/reporting-salon-map-seed.sql"), "utf8");
const payloadQuery = backfill.slice(backfill.indexOf("-- ===== BEGIN PAYLOAD QUERY"), backfill.indexOf("-- ===== END PAYLOAD QUERY"));

describe("backfill from Ask Sunny", () => {
  it("sends only metric codes that the hub's reviewed vocabulary holds, and every one of them", () => {
    const block = schema.slice(schema.indexOf("insert into reporting.metrics"));
    const hub = [...block.slice(0, block.indexOf(";\n")).matchAll(/\('comp_report', '([a-z0-9_]+)'/g)].map((m) => m[1]).sort();
    const list = payloadQuery.slice(payloadQuery.indexOf("hub_codes(code) as (values"), payloadQuery.indexOf("descs as"));
    const sent = [...list.matchAll(/\('([a-z0-9_]+)'\)/g)].map((m) => m[1]).sort();
    expect(sent).toEqual(hub);
    expect(hub).toHaveLength(40);
  });

  it("is limited to exactly the 15 approved salons of the seed file", () => {
    const seedNumbers = [...seed.matchAll(/\('(\d{4})', '[A-Z]{2}-[A-Z0-9]+',/g)].map((m) => m[1]).sort();
    const approved = payloadQuery.slice(payloadQuery.indexOf("approved(salon_number) as (values"), payloadQuery.indexOf("hub_codes"));
    const sent = [...approved.matchAll(/\('(\d{4})'\)/g)].map((m) => m[1]).sort();
    expect(seedNumbers).toHaveLength(15);
    expect(sent).toEqual(seedNumbers);
  });

  it("maps Ask Sunny's three sheets to the hub's three sheet keys, the ones the parsers use", () => {
    expect(payloadQuery).toContain("when 'CompReport(MTD) vs 2024' then 'mtd' when 'CompReport(MTD)' then 'rolling' when 'CompReport(YTD)' then 'ytd'");
    expect(COMP_PARSERS.map((p) => p.key)).toEqual(["comp_sales_mtd_vs_2024", "comp_sales_mtd_rolling", "comp_sales_ytd"]);
  });

  it("is a plain SELECT, never sends district or region (a manager's name), and uses the ingest function's payload shape", () => {
    const code = payloadQuery.replace(/--.*$/gm, "").replace(/'[^']*'/g, "''");
    expect(code).not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant)\b/i);
    expect(payloadQuery).not.toMatch(/'district'|'region'/);
    for (const key of ["family", "parser_key", "parser_version", "sha256", "received_at", "size_bytes", "as_of", "rows", "descriptors"]) expect(payloadQuery).toContain(`'${key}'`);
    expect(payloadQuery).toMatch(/'parser_key', 'sunny_backfill'/);
    expect("sunny_backfill").toMatch(/^[a-z0-9_]{1,40}$/);
  });
});
