#!/usr/bin/env bash
# Runs the L10 migration tests in a throwaway local Postgres (no Supabase project, no data).
# Usage: supabase/tests/run_l10_tests.sh
set -euo pipefail
# initdb refuses to run as root (cloud sessions): re-run as a throwaway system user.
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
for m in 20261022120000_hub_access 20261114120000_l10_meetings 20261115120000_l10_versioning 20261116120000_l10_recap_attendees 20261117120000_l10_recaps 20261119120000_l10_files; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub -f "$ROOT/supabase/tests/l10_meetings_test.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/l10_files_test.sql"
# The history test needs a meeting that has no earlier saves, so it gets its own fresh database.
"${P[@]}" -d postgres -c "create database hub_history"
# The API roles already exist (roles are shared by every database in the cluster), so skip creating them again.
sed -e '/^create role /d' -e '/^grant anon, authenticated, service_role to authenticator;/d' "$ROOT/supabase/tests/local_supabase_stub.sql" | "${P[@]}" -d hub_history -f -
for m in 20261022120000_hub_access 20261114120000_l10_meetings 20261115120000_l10_versioning 20261116120000_l10_recap_attendees 20261117120000_l10_recaps 20261119120000_l10_files 20261120120000_l10_history_screen; do
  "${P[@]}" -d hub_history -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub_history -f "$ROOT/supabase/tests/l10_history_test.sql"
