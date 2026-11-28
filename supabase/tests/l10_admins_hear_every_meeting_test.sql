-- Hub admins hear about every meeting, attendee or not (20261223120000_l10_admins_hear_every_meeting). SYNTHETIC data
-- only: invented names. Run after every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on
-- failure.
--
-- The owner, 28 Nov 2026, of the STC SD L10s in Ask Sunny: "i need to get notification ffom here too so i know they are
-- using it both apps", then "i know im not an attendee for all, i still need to get notified even if im not", "for all".
-- Before the migration a hub admin opened every meeting but heard nothing from one she does not attend.
\set ON_ERROR_STOP on
\o /dev/null

-- sd holds the first STC SD L10's role and saves there; gm holds the BCS GM L10's role and saves there; admin is a hub
-- admin who attends neither; admin_in is a hub admin who is ALSO listed on the SD L10 (one note, not two); out has no
-- role and is not listed.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'ah-sd@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'ah-gm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a3', 'ah-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a4', 'ah-admin-in@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a5', 'ah-out@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Sky District'),
  ('00000000-0000-0000-0000-0000000000a2', 'Gale Manager'),
  ('00000000-0000-0000-0000-0000000000a3', 'Ari Overseer'),
  ('00000000-0000-0000-0000-0000000000a4', 'Ivy Inside'),
  ('00000000-0000-0000-0000-0000000000a5', 'Oak Outside');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000a2', 'meeting_bcs_gm'),
  ('00000000-0000-0000-0000-0000000000a3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000a4', 'hub_admin');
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

-- 1. The SD uses her SD L10 (Ask Sunny): an issue is added and solved, a to-do is added and ticked done. The admin who
--    does not attend is told of each, like an attendee; the admin who also attends is told once; the outsider is not.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":false}]}');
select pg_temp.save('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
do $$
declare want text := 'issue_added|issues:i1|1;issue_solved|issues:i1|1;item_added|todos:t1|1;item_resolved|todos:t1|1';
begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000a3', 'stc-sd-one', want, 'admin who does not attend the SD L10');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000a4', 'stc-sd-one', want, 'admin who also attends (once)');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one', '', 'the SD who saved');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000a5', 'stc-sd-one', '', 'outsider');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000a2', 'stc-sd-one', '', 'another meeting''s attendee');
end $$;

-- 2. The same in Ask Bubbles' BCS GM L10: the admin hears of it too.
select pg_temp.save('00000000-0000-0000-0000-0000000000a2', 'bcs-gm', '{"issues":[{"id":"g1","title":"Low on lye","notes":"","resolved":false}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a3', 'bcs-gm', 'issue_added|issues:g1|1', 'admin, BCS GM L10');

-- 3. A recap is saved: the admin is told; never the person who did it. A time change stays for attendees only (asked
--    27 Nov 2026), so the admin who does not attend is not told of it.
select l10.record_recap('stc-sd-one', '00000000-0000-4000-8000-00000000a0f1', 4.5, 3, '00000000-0000-0000-0000-0000000000a1');
select l10._notify_schedule_change('stc-sd-one', 'schedule:weekly', 'Now Tuesdays 9:00', '00000000-0000-0000-0000-0000000000a1');
do $$ begin
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a3' and kind = 'recap_saved') <> 1 then
    raise exception 'recap: admin not told once'; end if;
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a4' and kind = 'recap_saved') <> 1 then
    raise exception 'recap: attending admin not told exactly once'; end if;
  if exists (select 1 from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a3' and kind = 'schedule_changed') then
    raise exception 'time change: a non-attending admin was told'; end if;
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a4' and kind = 'schedule_changed') <> 1 then
    raise exception 'time change: the admin who attends was not told'; end if;
  if exists (select 1 from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a1' and kind in ('recap_saved', 'schedule_changed')) then
    raise exception 'the SD was told of her own recap or time change'; end if;
  if exists (select 1 from app.notifications where recipient = '00000000-0000-0000-0000-0000000000a5') then
    raise exception 'outsider told'; end if;
end $$;

-- 4. An admin's own change is never sent back to her; the SD (an attendee) still hears of it.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000a3', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a3', 'stc-sd-one', '', 'admin who saved');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one', 'issue_added|issues:i2|1', 'SD hears of the admin''s change');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a4', 'stc-sd-one', 'issue_added|issues:i2|1', 'other admin');

-- 5. Her switch still wins: an admin who turns "an issue is added" off is not told.
delete from app.notifications;
insert into app.notification_prefs (user_id, kind, enabled) values ('00000000-0000-0000-0000-0000000000a3', 'issue_added', false);
select pg_temp.save('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false},{"id":"i3","title":"Towel order","notes":"","resolved":false}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a3', 'stc-sd-one', '', 'admin with issue_added off');
select pg_temp.expect('00000000-0000-0000-0000-0000000000a4', 'stc-sd-one', 'issue_added|issues:i3|1', 'admin with it on');
delete from app.notification_prefs where user_id = '00000000-0000-0000-0000-0000000000a3';

-- 6. Both apps' bells show them: Ask Sunny's for the SD L10, Ask Bubbles' for the BCS GM L10, each only its own.
delete from app.notifications;
select pg_temp.save('00000000-0000-0000-0000-0000000000a1', 'stc-sd-one',
  '{"issues":[{"id":"i1","title":"Bed 4 down","notes":"","resolved":true},{"id":"i2","title":"Front desk coverage","notes":"","resolved":false},{"id":"i3","title":"Towel order","notes":"","resolved":true}],"todos":[{"id":"t1","text":"Call the tech","owner":"","done":true}]}');
select pg_temp.save('00000000-0000-0000-0000-0000000000a2', 'bcs-gm',
  '{"issues":[{"id":"g1","title":"Low on lye","notes":"","resolved":true}]}');
do $$
declare sunny text[]; bubbles text[];
begin
  sunny := array(select meeting_key || '|' || kind from public.l10_partner_notifications_list('ask-sunny', 'ah-admin@example.test', 50, false));
  bubbles := array(select meeting_key || '|' || kind from public.l10_partner_notifications_list('ask-bubbles', 'ah-admin@example.test', 50, false));
  if sunny <> array['stc-sd-one|issue_solved'] then raise exception 'Ask Sunny bell: %', sunny; end if;
  if bubbles <> array['bcs-gm|issue_solved'] then raise exception 'Ask Bubbles bell: %', bubbles; end if;
  if public.l10_partner_notifications_unread_count('ask-sunny', 'ah-admin@example.test') <> 1 then raise exception 'Ask Sunny bell count'; end if;
end $$;

\o
select 'l10_admins_hear_every_meeting_test passed';
