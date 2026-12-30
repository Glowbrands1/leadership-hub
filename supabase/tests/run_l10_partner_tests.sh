#!/usr/bin/env bash
# Runs the partner access tests (20261130120000) in a throwaway local Postgres (no Supabase project, no data).
# The existing L10 test files are run AGAINST all the new migrations too, UNCHANGED, to prove nothing regressed.
# Each suite gets its own fresh cluster (roles are cluster-wide).
# Usage: supabase/tests/run_l10_partner_tests.sh
set -euo pipefail
# initdb refuses to run as root (cloud sessions): re-run as a throwaway system user.
if [ "$(id -u)" = 0 ]; then
  id pgdev >/dev/null 2>&1 || useradd --system --no-create-home pgdev
  exec runuser -u pgdev -- "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
MIGS="20261022120000_hub_access 20261114120000_l10_meetings 20261115120000_l10_versioning 20261116120000_l10_recap_attendees 20261117120000_l10_recaps 20261118120000_l10_org_chart_access 20261119120000_l10_files 20261119130000_l10_history_screen 20261124120000_notifications_tables 20261124120100_notifications_recorder 20261124120200_notifications_save_hooks 20261124120300_notifications_api 20261124120400_notifications_meeting_people 20261125120000_l10_auto_save_recaps 20261126120000_l10_recap_delete 20261127120000_l10_tracker 20261129120000_assistant_notes 20261130120000_l10_partner_access 20261201120000_l10_partner_send_note 20261202120000_l10_partner_admin 20261203120000_l10_stc_dm_no_reference 20261204120000_l10_partner_ask_bubbles 20261205120000_l10_recap_notes 20261206120000_l10_partner_email_alias 20261207120000_l10_gm_sd_meetings 20261208120000_l10_bcs_gm_tuesdays 20261209120000_notifications_meeting_activity 20261212120000_l10_meeting_schedule 20261213120000_calendar_reminders 20261215120000_l10_meeting_details 20261216120000_l10_partner_calendar_meetings 20261217120000_l10_meeting_time_edits 20261218120000_l10_calendar_names_for_all 20261219120000_l10_meeting_members 20261220120000_l10_one_off_any_date 20261222120000_l10_meeting_members_notify 20261223120000_l10_admins_hear_every_meeting 20261224120000_l10_notes_watch_all 20261226120000_l10_every_two_weeks 20261228120000_l10_stc_districts_renamed 20261230120000_l10_sd_access_dec7 20261231120000_l10_scorecard_auto_week 20270101120000_l10_scorecard_auto_week_all 20270104120000_l10_no_auto_end 20270107120000_l10_hr_crunch_meetings 20270108120000_l10_remove_attendee_archive_meeting 20270110120000_l10_ai_simply_done"
for t in l10_meetings_test l10_files_test l10_history_test l10_org_chart_test l10_notifications_test l10_auto_save_test l10_recap_delete_test assistant_notes_test l10_tracker_test l10_partner_test l10_partner_note_test l10_partner_admin_test l10_stc_dm_reference_test l10_partner_bubbles_test l10_recap_notes_test l10_partner_email_alias_test l10_gm_sd_meetings_test l10_notifications_activity_test l10_meeting_schedule_test calendar_reminders_test l10_meeting_details_test l10_partner_calendar_meetings_test l10_meeting_time_edits_test l10_attendee_access_test l10_calendar_names_for_all_test l10_meeting_members_test l10_one_off_any_date_test l10_meeting_members_notify_test l10_notes_watch_all_test l10_every_two_weeks_test l10_stc_districts_renamed_test l10_sd_access_dec7_test l10_scorecard_auto_week_test l10_scorecard_auto_week_all_test l10_no_auto_end_test l10_hr_crunch_meetings_test l10_remove_attendee_archive_test l10_ai_simply_done_test l10_lincoln_st_joseph_test people_page_test people_sd_scorecards_test; do
  DIR="$(mktemp -d)"; SOCK="$DIR/sock"; mkdir -p "$SOCK"
  "$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null
  "$BIN/pg_ctl" -D "$DIR/data" -o "-k $SOCK -c listen_addresses=''" -w start >/dev/null
  P=("$BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres)
  ok=0
  {
    "${P[@]}" -d postgres -c "create database hub" &&
    "${P[@]}" -d hub -f "$ROOT/supabase/tests/local_supabase_stub.sql" &&
    for m in $MIGS; do "${P[@]}" -d hub -f "$ROOT/supabase/migrations/$m.sql" || exit 1; done &&
    { [ "$t" != l10_notifications_test ] || "${P[@]}" -d hub -f "$ROOT/supabase/tests/notifications_pre_activity_defaults.sql"; } &&
    "${P[@]}" -d hub -f "$ROOT/supabase/tests/$t.sql"
  } && ok=1 || true
  "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"
  if [ "$ok" = 1 ]; then echo "ok $t"; else echo "FAILED $t"; exit 1; fi
done
