#!/usr/bin/env bash
# Runs the BCS nightly-upload tests (20270103120000, applied 15 Dec 2026) in a throwaway local Postgres (no Supabase project, no data):
# the existing BCS figures tests with the migration in place, the new function's tests, then (in a fresh copy of the
# migrated database) the rollback script and the existing tests again.
# Usage: supabase/tests/run_bcs_figures_machine_intake_tests.sh
set -euo pipefail
# initdb refuses to run as root (cloud sessions): re-run as a throwaway system user.
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
MIGS="20261022120000_hub_access 20270101120000_bcs_figures 20270103120000_bcs_figures_machine_intake"
DIR="$(mktemp -d)"; SOCK="$DIR/sock"; mkdir -p "$SOCK"
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
T="$ROOT/supabase/tests"
ok=0
{
  "${P[@]}" -d postgres -c "create database hub" &&
  "${P[@]}" -d hub -f "$T/local_supabase_stub.sql" &&
  for m in $MIGS; do "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql" || exit 1; done &&
  "${P[@]}" -d postgres -c "create database hub_rollback template hub" &&
  "${P[@]}" -d hub -f "$T/bcs_figures_test.sql" &&
  "${P[@]}" -d hub -f "$T/bcs_figures_machine_intake_test.sql" &&
  "${P[@]}" -d hub_rollback -f "$ROOT/supabase/rollbacks/20270103120000_bcs_figures_machine_intake_rollback.sql" &&
  "${P[@]}" -d hub_rollback -f "$T/bcs_figures_machine_intake_rollback_test.sql" &&
  "${P[@]}" -d hub_rollback -f "$T/bcs_figures_test.sql"
} && ok=1 || true
"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"
if [ "$ok" = 1 ]; then echo "ok bcs_figures_machine_intake_test"; else echo "FAILED bcs_figures_machine_intake_test"; exit 1; fi
