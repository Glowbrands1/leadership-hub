-- Meeting time edits tests (20261217120000). SYNTHETIC data only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 27 Nov 2026: "ability to edit times pls and make it recurring or just for that specific time and get people
-- notified for time changes if they are attendee for ALL apps".
\set ON_ERROR_STOP on
\o /dev/null

-- a1, a2: STC DM attendees. adm: hub_admin, attends nothing. out: no role. b1: BCS DM attendee.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'te-a1@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'te-a2@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a3', 'te-adm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a4', 'te-out@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a5', 'te-b1@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000a2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000a3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000a5', 'meeting_bcs_dm');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.as_user(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) $$;
create function pg_temp.notes(p_who text) returns setof app.notifications language sql as $$
  select * from app.notifications where recipient = p_who::uuid and kind = 'schedule_changed' order by created_at, id $$;

-- Start from a known schedule: STC DM on Mondays, no time, 90 min; no overrides.
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000a3', 'stc-dm', 1::smallint, null, 90::smallint);
delete from app.notifications;

-- 1. "Every week": an attendee sets the weekly time. The other attendee is told old -> new; the person who changed it
--    and the admin who attends nothing are not.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.l10_set_meeting_schedule('stc-dm', 1::smallint, '10:00'::time, 90::smallint);
reset role;
do $$ begin
  if (select schedule_time from l10.meetings where key = 'stc-dm') <> '10:00' then raise exception 'weekly time not saved'; end if;
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000a2')) <> 1 then raise exception 'a2 not told'; end if;
  if (select excerpt from pg_temp.notes('00000000-0000-0000-0000-0000000000a2')) <> 'Every week: from Mon · time not set · 90 min to Mon 10:00 AM · 90 min' then
    raise exception 'weekly note: %', (select excerpt from pg_temp.notes('00000000-0000-0000-0000-0000000000a2')); end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000a1')) then raise exception 'the person who changed it was told'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000a3')) then raise exception 'a non-attending admin was told'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000a5')) then raise exception 'another meeting''s attendee was told'; end if;
end $$;

-- 2. "Only this date": Mon, Nov 30 at 11:30; the weekly schedule stays; the calendar shows 11:30 that day only.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.l10_set_meeting_occurrence('stc-dm', '2026-11-30', '11:30'::time, null, false);
reset role;
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000a2', null, '2026-11-30', '2026-12-07');
begin
  if (select schedule_time from l10.meetings where key = 'stc-dm') <> '10:00' then raise exception 'one-off changed the weekly time'; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'date' = '2026-11-30' and e ->> 'start_time' = '11:30' and (e ->> 'one_off')::boolean and (e ->> 'minutes')::int = 90) then raise exception 'Nov 30 override: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'date' = '2026-12-07' and e ->> 'start_time' = '10:00' and not (e ->> 'one_off')::boolean) then raise exception 'Dec 7 weekly: %', r; end if;
  if (select excerpt from pg_temp.notes('00000000-0000-0000-0000-0000000000a2') offset 1) <> 'Mon, Nov 30 only: from 10:00 AM · 90 min to 11:30 AM · 90 min' then
    raise exception 'one-off note: %', (select array_agg(excerpt) from pg_temp.notes('00000000-0000-0000-0000-0000000000a2')); end if;
end $$;

-- 3. Cancel that date: it disappears from the calendar; clear it: back to the weekly time.
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a1', 'stc-dm', '2026-11-30', null, null, true);
do $$ begin
  if exists (select 1 from jsonb_array_elements(l10._calendar_as('00000000-0000-0000-0000-0000000000a2', null, '2026-11-30', '2026-11-30')) e where e ->> 'key' = 'stc-dm') then raise exception 'cancelled date still shown'; end if;
end $$;
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a1', 'stc-dm', '2026-11-30', null, null, false);
do $$ begin
  if exists (select 1 from l10.meeting_occurrences where meeting_key = 'stc-dm') then raise exception 'clear left an override'; end if;
  if not exists (select 1 from jsonb_array_elements(l10._calendar_as('00000000-0000-0000-0000-0000000000a2', null, '2026-11-30', '2026-11-30')) e where e ->> 'start_time' = '10:00') then raise exception 'not back to weekly'; end if;
end $$;

-- 4. An admin who attends nothing may change it; the attendees are told, the admin is not.
delete from app.notifications;
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a3', 'stc-dm', '2026-12-07', '09:00', 60::smallint, false);
do $$ begin
  if (select count(*) from app.notifications where kind = 'schedule_changed') <> 2 then raise exception 'both attendees should be told'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000a3')) then raise exception 'admin told'; end if;
end $$;

-- 5. Refused, nothing changed: a non-attendee, another meeting's attendee, no date, a bad length.
-- Changed on purpose (20261220120000): a date the meeting does not usually fall on is now an extra date
-- (l10_one_off_any_date_test.sql), so "no date" is the refused case here.
select pg_temp.expect_error($$ select l10._set_schedule_as('00000000-0000-0000-0000-0000000000a4', 'stc-dm', 2::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a5', 'stc-dm', '2026-12-14', '08:00'::time, null, false) $$, '42501');
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a1', 'stc-dm', null, '08:00'::time, null, false) $$, '22023');
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a1', 'stc-dm', '2026-12-14', '08:00'::time, 2::smallint, false) $$, '22023');
do $$ begin
  if (select schedule_weekday from l10.meetings where key = 'stc-dm') <> 1 then raise exception 'refused call changed the weekday'; end if;
  if exists (select 1 from l10.meeting_occurrences where on_date in ('2026-12-14', '2026-12-15')) then raise exception 'refused call stored an override'; end if;
end $$;

-- 6. From an Ask app: an attendee sets a one-off through Ask Sunny; Ask Bubbles cannot touch an STC meeting.
set role service_role;
select public.l10_partner_set_meeting_occurrence('ask-sunny', 'TE-A2@example.test', 'stc-dm', '2026-12-14', '13:00'::time, null, false);
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_occurrence('ask-bubbles', 'te-a2@example.test', 'stc-dm', '2026-12-21', '13:00'::time, null, false) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'te-out@example.test', 'stc-dm', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
reset role;
do $$ begin
  if not exists (select 1 from l10.meeting_occurrences where meeting_key = 'stc-dm' and on_date = '2026-12-14' and start_time = '13:00') then raise exception 'partner one-off not saved'; end if;
end $$;

-- 7. A person can turn these notes off; a turned-off kind is not written.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.notification_prefs_set('schedule_changed', false);
do $$ begin
  if (public.notification_prefs_get() ->> 'schedule_changed')::boolean then raise exception 'pref not off'; end if;
end $$;
reset role;
delete from app.notifications;
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000a1', 'stc-dm', '2026-12-21', '08:00'::time, null, false);
do $$ begin
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000a2')) then raise exception 'turned-off kind was written'; end if;
end $$;

-- 8. Grants: the internals are callable by nobody; the overrides table is unreadable to signed-in people.
set role authenticated;
select pg_temp.expect_error($$ select l10._set_occurrence_as(null, 'stc-dm', '2026-12-14', null, null, false) $$, '42501');
select pg_temp.expect_error($$ select * from l10.meeting_occurrences $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_occurrence('ask-sunny', 'te-a1@example.test', 'stc-dm', '2026-12-14', null, null, false) $$, '42501');
reset role;

-- Leave the seeded schedule for the suites after this one.
delete from l10.meeting_occurrences;
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000a3', 'stc-dm', 1::smallint, null, 90::smallint);
delete from app.notifications;

\o
select 'l10_meeting_time_edits_test passed';
