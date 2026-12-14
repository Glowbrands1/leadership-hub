#!/usr/bin/env bash
# Runs the BCS figures tests (20270101120000) in a throwaway local Postgres (no Supabase project, no data).
# Usage: supabase/tests/run_bcs_figures_tests.sh
set -euo pipefail
# initdb refuses to run as root (cloud sessions): re-run as a throwaway system user.
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
MIGS="20261022120000_hub_access 20270101120000_bcs_figures"
DIR="$(mktemp -d)"; SOCK="$DIR/sock"; mkdir -p "$SOCK"
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
ok=0
{
  "${P[@]}" -d postgres -c "create database hub" &&
  "${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql" &&
  for m in $MIGS; do "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql" || exit 1; done &&
  "${P[@]}" -d hub -f "$ROOT/supabase/tests/bcs_figures_test.sql"
} && ok=1 || true
"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"
if [ "$ok" = 1 ]; then echo "ok bcs_figures_test"; else echo "FAILED bcs_figures_test"; exit 1; fi
