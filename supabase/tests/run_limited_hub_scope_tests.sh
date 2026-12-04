#!/usr/bin/env bash
# Proves the limited-scope migration (20261227120000) and that the previous calendar
# (names for people who do not attend) is unchanged for everyone who is not limited.
# Throwaway local Postgres. No hosted project, no real data.
# Usage: supabase/tests/run_limited_hub_scope_tests.sh
set -euo pipefail
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
MIGS="20261022120000_hub_access 20261114120000_l10_meetings 20261115120000_l10_versioning 20261116120000_l10_recap_attendees 20261117120000_l10_recaps 20261118120000_l10_org_chart_access 20261119120000_l10_files 20261119130000_l10_history_screen 20261124120000_notifications_tables 20261124120100_notifications_recorder 20261124120200_notifications_save_hooks 20261124120300_notifications_api 20261124120400_notifications_meeting_people 20261125120000_l10_auto_save_recaps 20261126120000_l10_recap_delete 20261127120000_l10_tracker 20261129120000_assistant_notes 20261130120000_l10_partner_access 20261201120000_l10_partner_send_note 20261202120000_l10_partner_admin 20261203120000_l10_stc_dm_no_reference 20261204120000_l10_partner_ask_bubbles 20261205120000_l10_recap_notes 20261206120000_l10_partner_email_alias 20261207120000_l10_gm_sd_meetings 20261208120000_l10_bcs_gm_tuesdays 20261209120000_notifications_meeting_activity 20261212120000_l10_meeting_schedule 20261213120000_calendar_reminders 20261215120000_l10_meeting_details 20261216120000_l10_partner_calendar_meetings 20261217120000_l10_meeting_time_edits 20261218120000_l10_calendar_names_for_all 20261219120000_l10_meeting_members 20261220120000_l10_one_off_any_date 20261222120000_l10_meeting_members_notify 20261223120000_l10_admins_hear_every_meeting 20261224120000_l10_notes_watch_all 20261226120000_l10_every_two_weeks"
DIR="$(mktemp -d)"; SOCK="$DIR/sock"; mkdir -p "$SOCK"
trap '"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
"${P[@]}" -d postgres -c "create database hub"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql"
for m in $MIGS; do
  "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql"
done
"${P[@]}" -d hub -f "$ROOT/supabase/tests/limited_hub_scope_preamble.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/migrations/20261128120000_assistant_question_log.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/migrations/20261227120000_limited_hub_scope.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/l10_calendar_names_for_all_test.sql"
"${P[@]}" -d hub -f "$ROOT/supabase/tests/limited_hub_scope_test.sql"
echo "ok limited_hub_scope"
