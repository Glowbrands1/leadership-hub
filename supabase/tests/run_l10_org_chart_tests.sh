#!/usr/bin/env bash
# Runs the org chart access test in a throwaway local Postgres (no Supabase project, no data).
# Usage: supabase/tests/run_l10_org_chart_tests.sh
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
for m in 20261022120000_hub_access 20261114120000_l10_meetings 20261118120000_l10_org_chart_access; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub -f "$ROOT/supabase/tests/l10_org_chart_test.sql"
