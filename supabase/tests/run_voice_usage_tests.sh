#!/usr/bin/env bash
# Runs the voice usage tests (20261214120000, day zone 20261221120000) in a throwaway local Postgres (no Supabase project, no data), then races
# two real sessions against the per-minute cap: only one of two overlapping requests may get the last slot.
# Usage: supabase/tests/run_voice_usage_tests.sh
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
for m in 20261022120000_hub_access 20261214120000_voice_usage 20261221120000_voice_usage_central_day; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub -f "$ROOT/supabase/tests/voice_usage_test.sql"

# The race: a racer with 9 requests this minute. Session A takes the 10th and holds its transaction open for 2 s;
# session B starts meanwhile. B must wait for the lock, then see A's pending row and be refused.
# Its own fresh database: the test above filled today's company cap. The API roles already exist (roles are shared by
# every database in the cluster), so the stub skips creating them again.
"${P[@]}" -d postgres -c "create database hub_race"
sed -e '/^create role /d' -e '/^grant anon, authenticated, service_role to authenticator;/d' "$ROOT/supabase/tests/local_supabase_stub.sql" | "${P[@]}" -d hub_race -f -
for m in 20261022120000_hub_access 20261214120000_voice_usage 20261221120000_voice_usage_central_day; do
  "${P[@]}" -d hub_race -f "$ROOT/supabase/migrations/$m.sql"
done
U=00000000-0000-0000-0000-00000000e1a1
"${P[@]}" -d hub_race -c "insert into auth.users (id, email) values ('$U', 'racer.sample@example.test');
  insert into app.user_roles (user_id, role) values ('$U', 'salon_viewer');
  insert into app.voice_usage (user_id, created_at, status, clip_seconds, billed_seconds)
  select '$U', now() - interval '10 seconds', 'succeeded', 2, 2 from generate_series(1, 9);"
SESSION="select set_config('request.jwt.claims', json_build_object('sub', '$U', 'role', 'authenticated')::text, false); set role authenticated;"
"${P[@]}" -d hub_race -c "begin" -c "$SESSION" -c "select public.voice_usage_start(3) ->> 'ok'" -c "select pg_sleep(2)" -c "commit" >"$DIR/a.out" &
A=$!
sleep 0.5
"${P[@]}" -d hub_race -c "$SESSION" -c "select public.voice_usage_start(3) ->> 'reason'" >"$DIR/b.out"
wait "$A"
grep -qx true "$DIR/a.out" || { echo "FAILED race: first request was refused"; cat "$DIR/a.out"; exit 1; }
grep -qx minute "$DIR/b.out" || { echo "FAILED race: overlapping second request was not refused"; cat "$DIR/b.out"; exit 1; }
[ "$("${P[@]}" -d hub_race -c "select count(*) from app.voice_usage where user_id = '$U'")" = 10 ] || { echo "FAILED race: wrong row count"; exit 1; }
echo "ok voice_usage_race"
