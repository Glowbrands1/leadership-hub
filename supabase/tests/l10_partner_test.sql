-- Partner access tests (20261130120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every L10
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- app.profiles comes from a salon migration not run here; the same minimal stand-in as l10_history_test.sql.
create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
revoke all on app.profiles from public, anon, authenticated;

-- p1, p2: STC DM and BCS DM members (BCS DM is allowlisted below only for the parity check).
-- p3: STC DM member whose role has expired. lead: Leadership and STC DM. adm: hub_admin only.
-- (lead is also on BCS DM, so both parity meetings have the same members.) lo: Leadership only. none: no role at all.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'p1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'p2@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'p3@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'lead@example.test'),
  ('00000000-0000-0000-0000-0000000000c5', 'adm@example.test'),
  ('00000000-0000-0000-0000-0000000000c6', 'lo@example.test'),
  ('00000000-0000-0000-0000-0000000000c7', 'none@example.test');
-- Every account above can sign in (confirmed address). d1-d3 cannot, each for one reason, and all hold the role.
update auth.users set email_confirmed_at = now() - interval '30 days';
insert into auth.users (id, email, email_confirmed_at, banned_until, deleted_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'unconfirmed@example.test', null, null, null),
  ('00000000-0000-0000-0000-0000000000d2', 'banned@example.test', now() - interval '30 days', now() + interval '100 years', null),
  ('00000000-0000-0000-0000-0000000000d3', 'deleted@example.test', now() - interval '30 days', null, now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000d4', 'unbanned@example.test', now() - interval '30 days', now() - interval '1 day', null);
insert into app.user_roles (user_id, role, expires_at) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_stc_dm', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000c4', 'meeting_leadership', null),
  ('00000000-0000-0000-0000-0000000000c4', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000c4', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000c5', 'hub_admin', null),
  ('00000000-0000-0000-0000-0000000000c6', 'meeting_leadership', null),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000d4', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d4', 'meeting_bcs_dm', null);
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Pat Partner'),
  ('00000000-0000-0000-0000-0000000000c2', 'Quinn Partner'),
  ('00000000-0000-0000-0000-0000000000c4', 'Lee Leader');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated, service_role;

\set P1 '00000000-0000-0000-0000-0000000000c1'
\set P2 '00000000-0000-0000-0000-0000000000c2'
\set LEAD '00000000-0000-0000-0000-0000000000c4'

-- 1. Only service_role may call the partner functions; nobody may call the internals or has_role_for directly.
set role anon;
select pg_temp.expect_error($q$select public.l10_partner_whoami('ask-sunny', 'p1@example.test')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'p1@example.test', 'stc-dm')$q$, '42501');
reset role;
set role authenticated;
select pg_temp.as_user(:'P1');
select pg_temp.expect_error($q$select public.l10_partner_whoami('ask-sunny', 'p1@example.test')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'p1@example.test', 'stc-dm', 0, '{}')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_notifications_list('ask-sunny', 'p1@example.test')$q$, '42501');
select pg_temp.expect_error($q$select app.has_role_for('00000000-0000-0000-0000-0000000000c4', 'meeting_leadership')$q$, '42501');
select pg_temp.expect_error($q$select l10._save_meeting_as('00000000-0000-0000-0000-0000000000c1', 'stc-dm', 0, '{}')$q$, '42501');
select pg_temp.expect_error($q$select l10._partner_user('p1@example.test')$q$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($q$select l10._save_meeting_as('00000000-0000-0000-0000-0000000000c1', 'stc-dm', 0, '{}')$q$, '42501');
select pg_temp.expect_error($q$select app.has_role_for('00000000-0000-0000-0000-0000000000c1', 'meeting_stc_dm')$q$, '42501');
reset role;
do $$ begin
  if (select count(*) from l10.meeting_state) <> 0 then raise exception 'a refused call wrote something'; end if;
end $$;

-- 2. has_role keeps its rules (role or hub_admin, unexpired), now through has_role_for.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c5');
do $$ begin
  if not app.has_role('meeting_leadership') then raise exception 'hub_admin should imply every role'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
do $$ begin
  if app.has_role('meeting_stc_dm') then raise exception 'an expired role still counted'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c7');
do $$ begin
  if app.has_role('meeting_stc_dm') then raise exception 'a person with no role passed'; end if;
end $$;
reset role;
do $$ begin
  if not l10.user_can_open('00000000-0000-0000-0000-0000000000c5', 'stc-dm') then raise exception 'user_can_open: hub_admin'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000c3', 'stc-dm') then raise exception 'user_can_open: expired'; end if;
end $$;

-- 3. whoami: allowlisted meetings only, email matched case-insensitively, never other meetings.
set role service_role;
do $$
declare w jsonb;
begin
  w := public.l10_partner_whoami('ask-sunny', '  P1@Example.TEST ');
  if w ->> 'user_id' <> '00000000-0000-0000-0000-0000000000c1' then raise exception 'email case/space match failed: %', w; end if;
  if w ->> 'name' <> 'Pat Partner' then raise exception 'whoami name: %', w; end if;
  -- The STC DM L10 meets on Mondays (Bloom Growth; 20261215120000 changed its card from Tuesdays, on purpose).
  if w -> 'meetings' <> '[{"key":"stc-dm","name":"STC DM L10","team":"STC District Managers","cadence":"Mondays · 90 min","description":"STC district operations, staffing, and regional priorities."}]'::jsonb then
    raise exception 'p1 should see stc-dm only: %', w -> 'meetings';
  end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'lead@example.test') -> 'meetings') <> 1 then raise exception 'leader sees more than stc-dm'; end if;
  -- A hub admin sees exactly ask-sunny's allowlist (stc-dm, plus the three SD L10s since 17 Nov 2026).
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'adm@example.test') -> 'meetings') <> (select count(*) from l10.partner_meetings where partner_id = 'ask-sunny') then raise exception 'hub_admin sees more than the allowlist'; end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'lo@example.test') -> 'meetings') <> 0 then raise exception 'leadership-only person sees a meeting'; end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'p3@example.test') -> 'meetings') <> 0 then raise exception 'expired role still opens stc-dm'; end if;
  w := public.l10_partner_whoami('ask-sunny', 'nobody@example.test');
  if w ->> 'user_id' is not null or jsonb_array_length(w -> 'meetings') <> 0 then raise exception 'unknown email: %', w; end if;
  if (public.l10_partner_whoami('ask-sunny', '') ->> 'user_id') is not null or (public.l10_partner_whoami('ask-sunny', null) ->> 'user_id') is not null then
    raise exception 'blank email matched someone';
  end if;
  if (public.l10_partner_whoami('ask-sunny', 'p%@example.test') ->> 'user_id') is not null then raise exception 'email is matched as a pattern'; end if;
end $$;

-- 4. Off the allowlist is refused for everyone, whatever their role in the Hub.
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'lead@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'adm@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'lead@example.test', 'leadership', 0, '{}')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_end_meeting('ask-sunny', 'lead@example.test', 'leadership', 's', '', null, 0, '[]', '[]', '[]')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_history_list('ask-sunny', 'lead@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_history_get('ask-sunny', 'lead@example.test', 'leadership', 1)$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_history_range('ask-sunny', 'lead@example.test', 'leadership', 1, 2)$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_meeting_people('ask-sunny', 'lead@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_list_recaps('ask-sunny', 'lead@example.test', 'leadership')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'p1@example.test', 'no-such-meeting')$q$, '42501');
-- On the allowlist but not a member (or unknown, or expired): the same refusal.
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'lo@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'none@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'nobody@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'p3@example.test', 'stc-dm', 0, '{}')$q$, '42501');
reset role;
do $$ begin
  if (select count(*) from l10.meeting_state) <> 0 then raise exception 'a refused partner call wrote something'; end if;
end $$;

-- 5. Parity: the same edits made from the Hub (stc-dm) and through the partner path (bcs-dm, allowlisted for this
--    test only) leave the same state, history and notifications.
insert into l10.partner_meetings (partner_id, meeting_key, note) values ('ask-sunny', 'bcs-dm', 'test only');

\set D1 '{"issues":[{"id":"i1","title":"Hiring","notes":"ask @[Quinn Partner|00000000-0000-0000-0000-0000000000c2]"}]}'
\set D2 '{"issues":[{"id":"i1","title":"Hiring","notes":"ask @[Quinn Partner|00000000-0000-0000-0000-0000000000c2]","resolved":true},{"id":"i2","title":"Beds"}],"todos":[{"id":"t1","title":"Call landlord","owner":"Quinn Partner"}],"rocks":[{"id":"r1","title":"Open two salons","owner":"Quinn Partner"}]}'

set role authenticated;
select pg_temp.as_user(:'P1');
select public.l10_save_meeting('stc-dm', 0, :'D1');
select public.l10_save_meeting('stc-dm', 1, :'D2');
select public.l10_end_meeting('stc-dm', 'sess-1', 'cascade', 8, 3600, '[{"name":"Pat Partner"}]', '[]', '[]');
reset role;
set role service_role;
select public.l10_partner_save_meeting('ask-sunny', 'p1@example.test', 'bcs-dm', 0, :'D1');
select public.l10_partner_save_meeting('ask-sunny', 'P1@EXAMPLE.TEST', 'bcs-dm', 1, :'D2');
select public.l10_partner_end_meeting('ask-sunny', 'p1@example.test', 'bcs-dm', 'sess-1', 'cascade', 8, 3600, '[{"name":"Pat Partner"}]', '[]', '[]');
reset role;

do $$
declare a text; b text;
begin
  select string_agg(version || '|' || coalesce(updated_by::text, '-') || '|' || data::text, ';') into a from l10.meeting_state where meeting_key = 'stc-dm';
  select string_agg(version || '|' || coalesce(updated_by::text, '-') || '|' || data::text, ';') into b from l10.meeting_state where meeting_key = 'bcs-dm';
  if a is null or a <> b then raise exception 'state differs: hub % / partner %', a, b; end if;

  select string_agg(version || '|' || coalesce(saved_by::text, '-') || '|' || data::text, ';' order by version) into a from l10.meeting_state_history where meeting_key = 'stc-dm';
  select string_agg(version || '|' || coalesce(saved_by::text, '-') || '|' || data::text, ';' order by version) into b from l10.meeting_state_history where meeting_key = 'bcs-dm';
  if a is null or a <> b then raise exception 'history differs: hub % / partner %', a, b; end if;

  select string_agg(recipient || '|' || kind || '|' || item_id || '|' || count || '|' || coalesce(actor_id::text, '-') || '|' || coalesce(actor_name, '-') || '|' || coalesce(excerpt, '-'), ';' order by recipient, kind, item_id)
    into a from app.notifications where meeting_key = 'stc-dm';
  select string_agg(recipient || '|' || kind || '|' || item_id || '|' || count || '|' || coalesce(actor_id::text, '-') || '|' || coalesce(actor_name, '-') || '|' || coalesce(excerpt, '-'), ';' order by recipient, kind, item_id)
    into b from app.notifications where meeting_key = 'bcs-dm';
  -- Item ids carry the recap id, which differs between the two meetings: compare without them for recaps.
  a := regexp_replace(a, 'recap_saved\|[^|]*\|', 'recap_saved|<id>|', 'g');
  b := regexp_replace(b, 'recap_saved\|[^|]*\|', 'recap_saved|<id>|', 'g');
  if a is null or a = '' then raise exception 'the hub saves produced no notifications (test is not testing anything)'; end if;
  if a not like '%mention%' or a not like '%recap_saved%' then raise exception 'expected a mention and a recap note: %', a; end if;
  if a <> b then raise exception 'notifications differ: hub % / partner %', a, b; end if;

  select string_agg(session_id || '|' || coalesce(created_by::text, '-') || '|' || rating_avg || '|' || attendee_count, ';') into a from l10.meeting_recaps where meeting_key = 'stc-dm';
  select string_agg(session_id || '|' || coalesce(created_by::text, '-') || '|' || rating_avg || '|' || attendee_count, ';') into b from l10.meeting_recaps where meeting_key = 'bcs-dm';
  if a is null or a <> b then raise exception 'recaps differ: hub % / partner %', a, b; end if;
  if b not like '%00000000-0000-0000-0000-0000000000c1%' then raise exception 'partner recap not attributed to p1: %', b; end if;
end $$;

delete from l10.partner_meetings where partner_id = 'ask-sunny' and meeting_key = 'bcs-dm';

-- 6. Reads through the partner path match the Hub's own reads for the same person.
set role service_role;
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'p1@example.test', 'stc-dm', 1, '{}')$q$, 'L1001');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-sunny', 'p1@example.test', 'stc-dm', 2, '[]')$q$, '22023');
-- bcs-dm is off the allowlist again.
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'p1@example.test', 'bcs-dm')$q$, '42501');
create temp table partner_reads as
  select public.l10_partner_load_meeting('ask-sunny', 'p1@example.test', 'stc-dm') as loaded,
         (select jsonb_agg(h) from public.l10_partner_history_list('ask-sunny', 'p1@example.test', 'stc-dm') h) as history,
         public.l10_partner_history_get('ask-sunny', 'p1@example.test', 'stc-dm', 1) as v1,
         (select jsonb_agg(r) from public.l10_partner_history_range('ask-sunny', 'p1@example.test', 'stc-dm', 1, 2) r) as range,
         (select jsonb_agg(p) from public.l10_partner_meeting_people('ask-sunny', 'p1@example.test', 'stc-dm') p) as people,
         (select jsonb_agg(r.session_id) from public.l10_partner_list_recaps('ask-sunny', 'p1@example.test', 'stc-dm') r) as recaps;
reset role;
grant select on partner_reads to authenticated;
set role authenticated;
select pg_temp.as_user(:'P1');
do $$
declare r record;
begin
  select * into r from partner_reads;
  if r.loaded is distinct from public.l10_load_meeting('stc-dm') then raise exception 'load differs'; end if;
  if r.history is distinct from (select jsonb_agg(h) from public.l10_history_list('stc-dm') h) then raise exception 'history list differs'; end if;
  if r.v1 is distinct from public.l10_history_get('stc-dm', 1) then raise exception 'history get differs'; end if;
  if r.range is distinct from (select jsonb_agg(x) from public.l10_history_range('stc-dm', 1, 2) x) then raise exception 'history range differs'; end if;
  if r.people is distinct from (select jsonb_agg(p) from public.l10_meeting_people('stc-dm') p) then raise exception 'people differ'; end if;
  if r.recaps is distinct from (select jsonb_agg(x.session_id) from public.l10_list_recaps('stc-dm') x) then raise exception 'recaps differ'; end if;
  if (r.loaded ->> 'version')::int <> 2 then raise exception 'unexpected version: %', r.loaded; end if;
end $$;
reset role;

-- 7. Notifications through the partner path: the person's own, allowlisted meetings only; read state is shared.
delete from app.notifications;
insert into app.notifications (id, recipient, kind, meeting_key, item_id, excerpt, actor_id, actor_name) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000c4', 'mention', 'stc-dm', 'issues:x1', 'stc note', '00000000-0000-0000-0000-0000000000c1', 'Pat Partner'),
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-0000000000c4', 'mention', 'leadership', 'issues:x2', 'leadership note', '00000000-0000-0000-0000-0000000000c6', 'Lo'),
  ('00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-0000000000c1', 'mention', 'stc-dm', 'issues:x3', 'someone else''s note', '00000000-0000-0000-0000-0000000000c4', 'Lee Leader');
set role service_role;
do $$ begin
  if public.l10_partner_notifications_unread_count('ask-sunny', 'Lead@example.test') <> 1 then raise exception 'partner unread count should be 1 (stc-dm only)'; end if;
  if (select string_agg(excerpt, ',') from public.l10_partner_notifications_list('ask-sunny', 'lead@example.test')) <> 'stc note' then
    raise exception 'partner list leaked another meeting or person: %', (select string_agg(excerpt, ',') from public.l10_partner_notifications_list('ask-sunny', 'lead@example.test'));
  end if;
  -- Marking the leadership note or someone else's note through the partner path changes nothing.
  if public.l10_partner_notifications_mark_read('ask-sunny', 'lead@example.test', array['00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-00000000aa03']::uuid[]) <> 0 then
    raise exception 'partner marked a note it may not see';
  end if;
  if public.l10_partner_notifications_mark_all_read('ask-sunny', 'lead@example.test') <> 1 then raise exception 'mark all should mark the one stc note'; end if;
  if public.l10_partner_notifications_unread_count('ask-sunny', 'nobody@example.test') <> 0 then raise exception 'unknown email has notes'; end if;
  if (select count(*) from public.l10_partner_notifications_list('ask-sunny', 'nobody@example.test')) <> 0 then raise exception 'unknown email lists notes'; end if;
end $$;
reset role;
do $$ begin
  if (select read_at from app.notifications where id = '00000000-0000-0000-0000-00000000aa01') is null then raise exception 'stc note not read'; end if;
  if (select read_at from app.notifications where id = '00000000-0000-0000-0000-00000000aa02') is not null then raise exception 'leadership note was marked'; end if;
  if (select read_at from app.notifications where id = '00000000-0000-0000-0000-00000000aa03') is not null then raise exception 'other person''s note was marked'; end if;
end $$;
-- The Hub sees the same read state, and still sees every meeting.
set role authenticated;
select pg_temp.as_user(:'LEAD');
do $$ begin
  if public.notifications_unread_count() <> 1 then raise exception 'hub unread should be 1 (the leadership note)'; end if;
  if (select count(*) from public.notifications_list()) <> 2 then raise exception 'hub list should show both of the leader''s notes'; end if;
  if (select read_at from public.notifications_list() where meeting_key = 'stc-dm') is null then raise exception 'hub does not see the partner read'; end if;
end $$;
-- And a read in the Hub shows as read through the partner path.
select public.notifications_mark_all_read();
reset role;
update app.notifications set read_at = null where id = '00000000-0000-0000-0000-00000000aa01';
set role authenticated;
select pg_temp.as_user(:'LEAD');
select public.notifications_mark_read(array['00000000-0000-0000-0000-00000000aa01']::uuid[]);
reset role;
set role service_role;
do $$ begin
  if public.l10_partner_notifications_unread_count('ask-sunny', 'lead@example.test') <> 0 then raise exception 'partner does not see the hub read'; end if;
end $$;
reset role;

-- 8. Per partner: the allowlist is Ask Sunny's; another partner id (even with a valid signature of its own) opens nothing.
set role service_role;
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-bubbles', 'p1@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_save_meeting('ask-bubbles', 'p1@example.test', 'stc-dm', 2, '{}')$q$, '42501');
select pg_temp.expect_error($q$select * from public.l10_partner_history_list('ask-bubbles', 'p1@example.test', 'stc-dm')$q$, '42501');
do $$ begin
  -- Since 20261204120000 Ask Bubbles is allowlisted for bcs-dm (p1 holds that role too), so these checks are about
  -- stc-dm specifically: Ask Bubbles never sees or reads it. Ask Bubbles' own access is in l10_partner_bubbles_test.sql.
  if (public.l10_partner_whoami('ask-bubbles', 'p1@example.test') -> 'meetings') @> '[{"key":"stc-dm"}]' then raise exception 'another partner sees stc-dm'; end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'p1@example.test') -> 'meetings') <> 1 then raise exception 'ask-sunny lost stc-dm'; end if;
  if exists (select 1 from public.l10_partner_notifications_list('ask-bubbles', 'lead@example.test', 200, false) n where n.meeting_key = 'stc-dm') then raise exception 'another partner reads stc-dm notes'; end if;
  if (public.l10_partner_load_meeting('ask-sunny', 'p1@example.test', 'stc-dm') ->> 'version')::int < 1 then raise exception 'ask-sunny cannot load stc-dm'; end if;
end $$;

-- 9. Only accounts that can sign in: unconfirmed, banned and deleted accounts match nobody, even with the role.
do $$ begin
  if public.l10_partner_whoami('ask-sunny', 'unconfirmed@example.test') ->> 'user_id' is not null then raise exception 'unconfirmed account matched'; end if;
  if public.l10_partner_whoami('ask-sunny', 'banned@example.test') ->> 'user_id' is not null then raise exception 'banned account matched'; end if;
  if public.l10_partner_whoami('ask-sunny', 'deleted@example.test') ->> 'user_id' is not null then raise exception 'deleted account matched'; end if;
  if jsonb_array_length(public.l10_partner_whoami('ask-sunny', 'unbanned@example.test') -> 'meetings') <> 1 then raise exception 'an expired ban still blocks'; end if;
end $$;
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'unconfirmed@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'banned@example.test', 'stc-dm')$q$, '42501');
select pg_temp.expect_error($q$select public.l10_partner_load_meeting('ask-sunny', 'deleted@example.test', 'stc-dm')$q$, '42501');

-- 10. A nonce works once, on every instance (the database keeps it); a malformed one never works; old ones are cleared.
do $$ begin
  if not public.l10_partner_claim_nonce('ask-sunny', 'nonce-aaaaaaaaaaaaaaaa') then raise exception 'first use refused'; end if;
  if public.l10_partner_claim_nonce('ask-sunny', 'nonce-aaaaaaaaaaaaaaaa') then raise exception 'replay accepted'; end if;
  if public.l10_partner_claim_nonce('ask-bubbles', 'nonce-aaaaaaaaaaaaaaaa') then raise exception 'replay under another partner accepted'; end if;
  if public.l10_partner_claim_nonce('ask-sunny', 'short') then raise exception 'malformed nonce accepted'; end if;
end $$;
reset role;
update l10.partner_nonces set seen_at = now() - interval '11 minutes';
set role service_role;
do $$ begin
  if not public.l10_partner_claim_nonce('ask-sunny', 'nonce-bbbbbbbbbbbbbbbb') then raise exception 'fresh nonce refused'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from l10.partner_nonces where nonce = 'nonce-aaaaaaaaaaaaaaaa') then raise exception 'old nonce not cleared'; end if;
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_error($q$select public.l10_partner_claim_nonce('ask-sunny', 'nonce-cccccccccccccccc')$q$, '42501');
select pg_temp.expect_error($q$select count(*) from l10.partner_nonces$q$, '42501');
reset role;

\o
select 'l10 partner tests passed';
