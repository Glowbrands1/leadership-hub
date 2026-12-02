#!/usr/bin/env bash
# End to end: the partner API's operation handler (src/lib/partner/ops.ts) against every L10 migration in a throwaway
# local Postgres (no Supabase project, no data). Starts the database, then runs src/lib/partner/partner.e2e.pg.test.ts.
# Usage: supabase/tests/run_l10_partner_e2e_tests.sh   (needs `npm ci` first)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
# initdb refuses to run as root (cloud sessions): the database runs as a throwaway system user, the tests as us.
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  AS_PG=(runuser -u pgdev --)
else
  AS_PG=()
fi
DIR="$(mktemp -d)"; chmod 777 "$DIR"; SOCK="$DIR/sock"; mkdir -p "$SOCK"; chmod 777 "$SOCK"
cleanup() { "${AS_PG[@]}" "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
"${AS_PG[@]}" "$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"${AS_PG[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
"${P[@]}" -d postgres -c "create database hub"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql"
for m in 20261022120000_hub_access 20261114120000_l10_meetings 20261115120000_l10_versioning 20261116120000_l10_recap_attendees \
         20261117120000_l10_recaps 20261118120000_l10_org_chart_access 20261119120000_l10_files 20261119130000_l10_history_screen \
         20261124120000_notifications_tables 20261124120100_notifications_recorder 20261124120200_notifications_save_hooks \
         20261124120300_notifications_api 20261124120400_notifications_meeting_people 20261125120000_l10_auto_save_recaps \
         20261126120000_l10_recap_delete 20261127120000_l10_tracker 20261129120000_assistant_notes \
         20261130120000_l10_partner_access 20261201120000_l10_partner_send_note 20261202120000_l10_partner_admin \
         20261203120000_l10_stc_dm_no_reference 20261204120000_l10_partner_ask_bubbles 20261205120000_l10_recap_notes \
         20261206120000_l10_partner_email_alias 20261207120000_l10_gm_sd_meetings 20261208120000_l10_bcs_gm_tuesdays 20261209120000_notifications_meeting_activity \
         20261212120000_l10_meeting_schedule 20261213120000_calendar_reminders 20261215120000_l10_meeting_details 20261216120000_l10_partner_calendar_meetings 20261217120000_l10_meeting_time_edits 20261218120000_l10_calendar_names_for_all 20261219120000_l10_meeting_members 20261220120000_l10_one_off_any_date 20261222120000_l10_meeting_members_notify 20261223120000_l10_admins_hear_every_meeting 20261224120000_l10_notes_watch_all 20261226120000_l10_every_two_weeks; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql" >/dev/null 2>&1 || { echo "FAILED migration $m"; exit 1; }
done
cd "$ROOT"
L10_E2E_PG_SOCKET="$SOCK" npx vitest run --no-file-parallelism src/lib/partner/partner.e2e.pg.test.ts src/lib/partner/every-two-weeks-across-apps.e2e.pg.test.ts
echo "ok l10_partner_e2e"
