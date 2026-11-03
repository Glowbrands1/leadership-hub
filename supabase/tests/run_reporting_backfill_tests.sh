#!/usr/bin/env bash
# Backfill tests in a throwaway local Postgres, on SYNTHETIC Ask Sunny tables (no real data, no network).
# Usage: supabase/tests/run_reporting_backfill_tests.sh
set -euo pipefail
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
DIR="$(mktemp -d)"
SOCK="$DIR/sock"; mkdir -p "$SOCK"
trap '"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
"${P[@]}" -d postgres -c "create database hub"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql"
for m in 20261022120000_hub_access 20261022120100_salon_schema 20261120120000_reporting_schema 20261120120100_reporting_ingest 20261120120200_reporting_reads; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub -f "$ROOT/supabase/tests/reporting_backfill_synthetic_sunny.sql"
# the payload query exactly as written in the docs file (between its markers), as a view the test reads
{ echo "create view backfill_payloads as"; sed -n '/-- ===== BEGIN PAYLOAD QUERY =====/,/-- ===== END PAYLOAD QUERY =====/p' "$ROOT/docs/reporting-backfill-from-sunny.sql" | grep -v '^-- =====' | sed -e 's/order by sheet, period_end;$//' -e '$s/;$//'; echo ";"; } > "$DIR/view.sql"
"${P[@]}" -d hub -f "$DIR/view.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/reporting_backfill_test.sql"

# The command-line script against the same local database (both ends are the local database; read-only on the Sunny side).
if command -v node >/dev/null 2>&1 && [ -d "$ROOT/node_modules/pg" ]; then
  URL="postgresql://postgres@/hub?host=$SOCK"
  HUBURL="postgresql://reporting_ingest@/hub?host=$SOCK"
  "${P[@]}" -d hub -c "truncate reporting.comp_facts, reporting.comp_descriptors, reporting.rejected_rows, reporting.ingestions, reporting.files cascade"
  OUT="$(cd "$ROOT" && SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs)"
  echo "$OUT" | grep -q "DRY RUN: rolled back" || { echo "script dry run did not roll back"; echo "$OUT"; exit 1; }
  echo "$OUT" | grep -q "payloads=4 .*failures=0" || { echo "script totals wrong"; echo "$OUT"; exit 1; }
  [ "$("${P[@]}" -d hub -c 'select count(*) from reporting.comp_facts')" = "0" ] || { echo "dry run left rows"; exit 1; }
  # --only loads just the chosen sheet/date, whole; bad or unmatched selectors are refused
  (cd "$ROOT" && SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs --only ytd:1999-01-01 >/dev/null 2>&1) && { echo "unmatched --only must fail"; exit 1; } || true
  (cd "$ROOT" && SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs --only rolling >/dev/null 2>&1) && { echo "malformed --only must fail"; exit 1; } || true
  OUT1="$(cd "$ROOT" && REPORTING_BACKFILL_APPROVED=yes SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs --only rolling:2026-10-31 --apply)"
  echo "$OUT1" | grep -q "payloads=1 .*failures=0" || { echo "--only should load exactly one payload"; echo "$OUT1"; exit 1; }
  [ "$("${P[@]}" -d hub -c "select count(*) from reporting.comp_facts where sheet <> 'rolling'")" = "0" ] || { echo "--only touched other sheets"; exit 1; }
  "${P[@]}" -d hub -c "truncate reporting.comp_facts, reporting.comp_descriptors, reporting.rejected_rows, reporting.ingestions, reporting.files cascade"
  (cd "$ROOT" && SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs --apply >/dev/null 2>&1) && { echo "--apply without approval must be refused"; exit 1; } || true
  (cd "$ROOT" && REPORTING_BACKFILL_APPROVED=yes SUNNY_DB_URL="$URL" REPORTING_INGEST_DB_URL="$HUBURL" node tools/reporting-backfill.mjs --apply >/dev/null)
  [ "$("${P[@]}" -d hub -c 'select count(*) from reporting.comp_facts')" = "13" ] || { echo "apply wrote wrong count"; exit 1; }
  echo "backfill script tests passed"
else
  echo "node or pg not available: script test skipped"
fi
