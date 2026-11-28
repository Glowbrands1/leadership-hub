-- Only a watcher hears every meeting (20261224120000_l10_notes_watch_all). SYNTHETIC data only: invented names. Run
-- after every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 28 Nov 2026, of the STC SD L10s in Ask Sunny: "i need to get notification ffom here too so i know they are
-- using it both apps", "i know im not an attendee for all, i still need to get notified even if im not", then "it's
-- just for me. So for the hub people, they should only get notified when they're attendees. But for me, I am the
-- developer. I need to see notifications from everyone, from all meetings".
\set ON_ERROR_STOP on
\o /dev/null

-- sd holds the first STC SD L10's role and saves there; gm holds the BCS GM L10's role and saves there; dev is a hub
-- admin who holds notes_watch_all and attends neither; admin is a hub admin who is no watcher and attends neither;
-- dev_in is a watcher and hub admin who is ALSO listed on the SD L10 (one note, not two); bare holds notes_watch_all
-- but can open no meeting; out has no role and is not listed.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'nw-sd@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'nw-gm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d3', 'nw-dev@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d4', 'nw-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d5', 'nw-dev-in@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d6', 'nw-bare@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d7', 'nw-out@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000d1', 'Sky District'),
  ('00000000-0000-0000-0000-0000000000d2', 'Gale Manager'),
  ('00000000-0000-0000-0000-0000000000d3', 'Dev Watcher'),
  ('00000000-0000-0000-0000-0000000000d4', 'Ari Admin'),
  ('00000000-0000-0000-0000-0000000000d5', 'Ivy Inside'),
  ('00000000-0000-0000-0000-0000000000d6', 'Bea Bare'),
  ('00000000-0000-0000-0000-0000000000d7', 'Oak Outside');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_bcs_gm'),
  ('00000000-0000-0000-0000-0000000000d3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d3', 'notes_watch_all'),
  ('00000000-0000-0000-0000-0000000000d4', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d5', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d5', 'notes_watch_all'),
  ('00000000-0000-0000-0000-0000000000d6', 'notes_watch_all');
insert into l10.meeting_members (meeting_key, name) values ('stc-sd-one', 'Ivy Inside');

create function pg_temp.notes(uid text, key text) returns text language sql as $$
  select coalesce(string_agg(kind || '|' || item_id || '|' || count, ';' order by kind, item_id), '')
  from app.notifications where recipient = uid::uuid and meeting_key = key $$;
create function pg_temp.expect(uid text, key text, want text, label text) returns void language plpgsql as $$
begin
  if pg_temp.notes(uid, key) <> want then raise exception '%: expected "%" but got "%"', label, want, pg_temp.notes(uid, key); end if;
end $$;
-- Saves as the given person on top of the meeting's current version.
create function pg_temp.save(who text, key text, doc text) returns void language plpgsql as $$
declare v integer;
begin
  select coalesce(max(version), 0) into v from l10.meeting_state where meeting_key = key;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, false);
  perform public.l10_save_meeting(key, v, doc::jsonb);
  perform set_config('role', 'postgres', true);
end $$;

-- 0. The role grants no access: a watcher with nothing else opens no meeting and is not meetings-only.
do $$ begin
  if app.has_role_for('00000000-0000-0000-0000-0000000000d6', 'meeting_stc_sd_one') then raise exception 'notes_watch_all opened a meeting'; end if;
  if app.has_role_for('00000000-0000-0000-0000-0000000000d6', 'hub_admin') then raise exception 'notes_watch_all made an admin'; end if;
end $$;

-- 1. The SD uses her SD L10 (Ask Sunny): an issue is added and solved, a to-do is added and ticked done. The developer
--    (watcher, attends nothing) is told of each; the watcher who also attends is told once; a hub admin who is no
--    watcher is NOT told (attendees only); a watcher who cannot open the meeting is not told; nor the outsider.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":false}]}');
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
do $$
declare want text := 'issue_added|issues:i1|1;issue_solved|issues:i1|1;item_added|todos:t1|1;item_resolved|todos:t1|1';
begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d3', 'stc-sd-one', want, 'the developer (watcher, attends nothing)');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d5', 'stc-sd-one', want, 'watcher who also attends (once)');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d4', 'stc-sd-one', '', 'hub admin who is no watcher and attends nothing');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d6', 'stc-sd-one', '', 'watcher who cannot open the meeting');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one', '', 'the SD who saved');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d7', 'stc-sd-one', '', 'outsider');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000d2', 'stc-sd-one', '', 'another meeting''s attendee');
end $$;

-- 2. The same in Ask Bubbles' BCS GM L10: the developer hears of it; the other admin does not.
select pg_temp.save('00000000-0000-0000-0000-0000000000d2', 'bcs-gm', '{"issues":[{"id":"g1","title":"Low on lye","notes":"","resolved":false}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d3', 'bcs-gm', 'issue_added|issues:g1|1', 'developer, BCS GM L10');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d4', 'bcs-gm', '', 'other admin, BCS GM L10');

-- 3. A recap is saved: the developer is told, the other admin is not, never the person who saved it. A time change
--    stays for attendees only (asked 27 Nov 2026).
select l10.record_recap('stc-sd-one', '00000000-0000-4000-8000-00000000d0f1', 4.5, 3, '00000000-0000-0000-0000-0000000000d1');
select l10._notify_schedule_change('stc-sd-one', 'schedule:weekly', 'Now Tuesdays 9:00', '00000000-0000-0000-0000-0000000000d1');
do $$ begin
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000d3' and kind = 'recap_saved') <> 1 then
    raise exception 'recap: developer not told once'; end if;
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000d5' and kind = 'recap_saved') <> 1 then
    raise exception 'recap: attending watcher not told exactly once'; end if;
  if exists (select 1 from app.notifications where recipient in ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000d7')) then
    raise exception 'recap: told someone who is neither attendee nor a watcher who can open it'; end if;
  if exists (select 1 from app.notifications where recipient = '00000000-0000-0000-0000-0000000000d3' and kind = 'schedule_changed') then
    raise exception 'time change: the developer, who does not attend, was told'; end if;
  if exists (select 1 from app.notifications where recipient = '00000000-0000-0000-0000-0000000000d1' and kind in ('recap_saved', 'schedule_changed')) then
    raise exception 'the SD was told of her own recap or time change'; end if;
end $$;

-- 4. The developer's own change is never sent back to her; the SD (an attendee) still hears of it.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000d3', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d3', 'stc-sd-one', '', 'developer who saved');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one', 'issue_added|issues:i2|1', 'SD hears of the developer''s change');

-- 5. Her switch still wins: a watcher who turns "an issue is added" off is not told.
delete from app.notifications;
insert into app.notification_prefs (user_id, kind, enabled) values ('00000000-0000-0000-0000-0000000000d3', 'issue_added', false);
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false},{"id":"i3","title":"Towel order","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d3', 'stc-sd-one', '', 'watcher with issue_added off');
select pg_temp.expect('00000000-0000-0000-0000-0000000000d5', 'stc-sd-one', 'issue_added|issues:i3|1', 'watcher with it on');
delete from app.notification_prefs where user_id = '00000000-0000-0000-0000-0000000000d3';

-- 6. Both apps' bells show them to the developer: Ask Sunny's for the SD L10, Ask Bubbles' for the BCS GM L10.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false},{"id":"i3","title":"Towel order","notes":"","resolved":true}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.save('00000000-0000-0000-0000-0000000000d2', 'bcs-gm',
  '{"issues":[{"id":"g1","title":"Low on lye","notes":"","resolved":true}]}');
do $$
declare sunny text[]; bubbles text[];
begin
  sunny := array(select meeting_key || '|' || kind from public.l10_partner_notifications_list('ask-sunny', 'nw-dev@example.test', 50, false));
  bubbles := array(select meeting_key || '|' || kind from public.l10_partner_notifications_list('ask-bubbles', 'nw-dev@example.test', 50, false));
  if sunny <> array['stc-sd-one|issue_solved'] then raise exception 'Ask Sunny bell: %', sunny; end if;
  if bubbles <> array['bcs-gm|issue_solved'] then raise exception 'Ask Bubbles bell: %', bubbles; end if;
  if exists (select 1 from public.l10_partner_notifications_list('ask-sunny', 'nw-admin@example.test', 50, false)) then
    raise exception 'Ask Sunny bell: the other admin has notes'; end if;
end $$;

\o
select 'l10_notes_watch_all_test passed';
