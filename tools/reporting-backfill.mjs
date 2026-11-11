#!/usr/bin/env node
/**
 * One-time backfill of Ask Sunny's Comp Report history into the hub through reporting.ingest_report (every guard of the reviewed function
 * applies). DRAFT: not run against anything real by its author. Plan: docs/reporting-backfill-from-sunny.md.
 *
 *   SUNNY_DB_URL='postgresql://<READ-ONLY role>@<sunny host>/postgres?sslmode=require' \
 *   REPORTING_INGEST_DB_URL='postgresql://reporting_ingest.<ref>:<pw>@<pooler>/postgres?sslmode=require' \
 *   node tools/reporting-backfill.mjs            # DRY RUN: everything happens in one transaction that is ROLLED BACK
 *   REPORTING_BACKFILL_APPROVED=yes ... node tools/reporting-backfill.mjs --apply     # commits (only after Paulyne's approval)
 *
 * Load only some sheets/dates (e.g. the two sets not applied yet), each one whole, in one ingest call apiece:
 *   node tools/reporting-backfill.mjs --only rolling:2026-10-31,mtd:2026-09-17            # dry run
 *   REPORTING_BACKFILL_APPROVED=yes node tools/reporting-backfill.mjs --only rolling:2026-10-31,mtd:2026-09-17 --apply
 * Anything already in the hub is reported as already_ingested and left alone; a selector that matches nothing is an error.
 *
 * Both connection strings come from the environment only; they are never printed. The Ask Sunny session is opened READ ONLY and only the
 * SELECT between the markers of docs/reporting-backfill-from-sunny.sql runs there. Output is counts and fixed words only: no figure,
 * salon name or number is printed. Exit code 0 only if every payload was ingested (or was already ingested).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const apply = process.argv.includes("--apply");
const sunnyUrl = process.env.SUNNY_DB_URL ?? "";
const hubUrl = process.env.REPORTING_INGEST_DB_URL ?? "";
if (!sunnyUrl || !hubUrl) {
  console.error("Set SUNNY_DB_URL (read-only) and REPORTING_INGEST_DB_URL in the environment.");
  process.exit(2);
}
if (apply && process.env.REPORTING_BACKFILL_APPROVED !== "yes") {
  console.error("--apply needs REPORTING_BACKFILL_APPROVED=yes (set it only after Paulyne's approval).");
  process.exit(2);
}

const onlyIdx = process.argv.indexOf("--only");
const only = onlyIdx >= 0 ? (process.argv[onlyIdx + 1] ?? "").split(",").filter(Boolean) : null;
if (only && (only.length === 0 || !only.every((x) => /^(mtd|rolling|ytd):\d{4}-\d{2}-\d{2}$/.test(x)))) {
  console.error("--only takes sheet:date pairs, e.g. --only rolling:2026-10-31,mtd:2026-09-17 (sheet is mtd, rolling or ytd).");
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const file = readFileSync(join(here, "..", "docs", "reporting-backfill-from-sunny.sql"), "utf8");
const from = file.indexOf("-- ===== BEGIN PAYLOAD QUERY =====");
const to = file.indexOf("-- ===== END PAYLOAD QUERY =====");
if (from < 0 || to < 0) throw new Error("payload query markers not found");
const query = file.slice(from, to);
if (/\b(insert|update|delete|drop|alter|create|truncate|grant)\b/i.test(query.replace(/--.*$/gm, "").replace(/'[^']*'/g, "''"))) {
  throw new Error("the payload query must be a plain SELECT");
}

const sunny = new pg.Client({ connectionString: sunnyUrl, application_name: "hub-backfill-read" });
const hub = new pg.Client({ connectionString: hubUrl, application_name: "hub-backfill-ingest" });
let failures = 0;
let hubConnected = false;
try {
  await sunny.connect();
  await sunny.query("begin read only");
  const { rows: allRows } = await sunny.query(query);
  await sunny.query("rollback");
  const keyOf = (r) => `${r.sheet}:${new Date(r.period_end).toISOString().slice(0, 10)}`;
  const rows = only ? allRows.filter((r) => only.includes(keyOf(r))) : allRows;
  if (only && only.some((k) => !rows.some((r) => keyOf(r) === k))) throw new Error("a --only selector matched nothing");
  await hub.connect();
  hubConnected = true;
  await hub.query("begin");
  const totals = { payloads: 0, rows_in: 0, rows_written: 0, unmapped: 0, already: 0 };
  for (const row of rows) {
    const { rows: out } = await hub.query("select reporting.ingest_report($1::jsonb) as r", [JSON.stringify(row.payload)]);
    const r = out[0].r;
    const status = String(r.status);
    const ok = status === "ingested" || status === "ingested_with_rejections" || status === "already_ingested";
    if (!ok) failures += 1;
    totals.payloads += 1;
    if (status === "already_ingested") totals.already += 1;
    totals.rows_in += Number(r.rows_in ?? 0);
    totals.rows_written += Number(r.rows_written ?? 0);
    totals.unmapped += Number(r.unmapped ?? 0);
    const date = new Date(row.period_end).toISOString().slice(0, 10);
    console.log(`${ok ? "ok  " : "FAIL"} ${String(row.sheet).padEnd(8)} ${date}  ${status}${r.reason ? ` (${r.reason})` : ""}  sent=${row.row_count} written=${r.rows_written ?? 0} unmapped=${r.unmapped ?? 0} superseded=${r.rows_superseded ?? 0}`);
  }
  console.log(`\npayloads=${totals.payloads} already_ingested=${totals.already} rows_sent=${rows.reduce((n, r) => n + Number(r.row_count), 0)} rows_written=${totals.rows_written} unmapped=${totals.unmapped} failures=${failures}`);
  if (apply && failures === 0) {
    await hub.query("commit");
    console.log("APPLIED: committed.");
  } else {
    await hub.query("rollback");
    console.log(apply ? "NOT APPLIED: a payload failed, everything rolled back." : "DRY RUN: rolled back, nothing was written.");
  }
} catch {
  failures += 1;
  console.error("The backfill stopped on an error (no details are printed because they could contain connection settings). Nothing was committed.");
  if (hubConnected) await hub.query("rollback").catch(() => undefined);
} finally {
  await sunny.end().catch(() => undefined);
  await hub.end().catch(() => undefined);
}
process.exit(failures === 0 ? 0 : 1);
