-- For the suites written before 20261209120000_notifications_meeting_activity (l10_notifications_test.sql): puts back
-- the defaults they were written for, so they keep proving mentions, owner notes, folding and caps exactly as before
-- when run after every migration. Then "an issue is added" was off and the activity kinds (item_added, item_resolved,
-- item_archived) did not exist. The new defaults are tested in l10_notifications_activity_test.sql.
create or replace function app.notification_default(p_kind text)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('mention','todo_assigned','rock_added','rock_changed','issue_solved','recap_saved','ai_suggestion','message','more') $$;
