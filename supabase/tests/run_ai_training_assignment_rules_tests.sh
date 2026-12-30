#!/usr/bin/env bash
# Runs the AI Training assignment rules tests (20270113120000) in a throwaway local Postgres (no Supabase project, no data).
# Usage: supabase/tests/run_ai_training_assignment_rules_tests.sh
set -euo pipefail
# initdb refuses to run as root (cloud sessions): re-run as a throwaway system user.
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
MIGS="20261022120000_hub_access 20261225120000_ai_training 20270104120000_ai_training_submitters 20270105120000_ai_training_assignments 20270112120000_ai_training_assignment_periods 20270113120000_ai_training_assignment_rules"
DIR="$(mktemp -d)"; SOCK="$DIR/sock"; mkdir -p "$SOCK"
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
ok=0
{
  "${P[@]}" -d postgres -c "create database hub" &&
  "${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql" &&
  for m in $MIGS; do "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql" || exit 1; done &&
  "${P[@]}" -d hub -f "$ROOT/supabase/tests/ai_training_assignment_rules_test.sql"
} && ok=1 || true
"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"
if [ "$ok" = 1 ]; then echo "ok ai_training_assignment_rules_test"; else echo "FAILED ai_training_assignment_rules_test"; exit 1; fi
