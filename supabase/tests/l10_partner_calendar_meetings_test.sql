-- Partner calendar meetings tests (20261216120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every L10
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 27 Nov 2026: "can u ask it to plot the calendar pls for all meetings recurring DM L10 etc" — an admin's Ask
-- Sunny Calendar showed only the STC DM L10.
\set ON_ERROR_STOP on
\o /dev/null

-- Since 20261218120000 the calendar readers also list, by name and day only, the meetings a person does not attend
-- (attending false; the owner, 27 Nov 2026, "B"). These checks are about the meetings the person attends, so they read
-- the attending rows (pg_temp.att); l10_calendar_names_for_all_test.sql covers the rest. Changed on purpose.
create function pg_temp.att(r jsonb) returns jsonb language sql as $att$
  select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(r) e where coalesce((e ->> 'attending')::boolean, true) $att$;

-- adm: hub_admin. s1: STC DM member. l1: Leadership member only. b1: BCS DM member. nc: hub_admin, never confirmed.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'pcm-adm@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'pcm-s1@example.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'pcm-l1@example.test'),
  ('00000000-0000-0000-0000-0000000000e4', 'pcm-b1@example.test'),
  ('00000000-0000-0000-0000-0000000000e5', 'pcm-nc@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days' where email like 'pcm-%' and email <> 'pcm-nc@example.test';
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000e3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e4', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000e5', 'hub_admin');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

create function pg_temp.keys(r jsonb) returns text[] language sql as $$
  select coalesce(array_agg(distinct e ->> 'key' order by e ->> 'key'), '{}') from jsonb_array_elements(r) e $$;

set role service_role;

-- 1. An admin's Ask Sunny calendar plots every STC and shared L10 with a day: STC DM (Mon), Leadership (Mon 9:00) and
--    Maintenance (Wed); never a BCS one. The SD L10s have no day, so they have no occurrences (they are listed by the
--    schedules reader instead).
do $$
declare r jsonb := pg_temp.att(public.l10_partner_calendar('ask-sunny', 'pcm-adm@example.test', '2026-11-30', '2026-12-06'));
begin
  if pg_temp.keys(r) <> array['leadership', 'maintenance', 'stc-dm'] then raise exception 'sunny admin calendar: %', pg_temp.keys(r); end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'leadership' and e ->> 'date' = '2026-11-30' and e ->> 'start_time' = '09:00') then raise exception 'leadership Monday 9:00 missing: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'maintenance' and e ->> 'date' = '2026-12-02') then raise exception 'maintenance Wednesday missing: %', r; end if;
  -- opens_in_app: the STC DM L10 opens in Ask Sunny; Leadership and Maintenance open in the Hub.
  if exists (select 1 from jsonb_array_elements(r) e where (e ->> 'opens_in_app')::boolean <> (e ->> 'key' = 'stc-dm')) then raise exception 'opens_in_app: %', r; end if;
end $$;

-- 2. Ask Bubbles: BCS DM, BCS GM, Leadership and Maintenance; never an STC meeting.
do $$
declare r jsonb := pg_temp.att(public.l10_partner_calendar('ask-bubbles', 'pcm-adm@example.test', '2026-11-30', '2026-12-06'));
begin
  if pg_temp.keys(r) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance'] then raise exception 'bubbles admin calendar: %', pg_temp.keys(r); end if;
  if exists (select 1 from jsonb_array_elements(r) e where (e ->> 'opens_in_app')::boolean <> (e ->> 'key' in ('bcs-dm', 'bcs-gm'))) then raise exception 'bubbles opens_in_app: %', r; end if;
end $$;

-- 3. The role still applies: a Leadership member sees only Leadership; an STC DM member only the STC DM L10; a BCS DM
--    member nothing in Sunny; unknown and unconfirmed emails nothing; an unknown partner nothing.
do $$
begin
  if pg_temp.keys(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'pcm-l1@example.test', '2026-11-30', '2026-12-06'))) <> array['leadership'] then raise exception 'l1 sunny'; end if;
  if pg_temp.keys(pg_temp.att(public.l10_partner_calendar('ask-bubbles', 'pcm-l1@example.test', '2026-11-30', '2026-12-06'))) <> array['leadership'] then raise exception 'l1 bubbles'; end if;
  if pg_temp.keys(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'PCM-S1@example.test ', '2026-11-30', '2026-12-06'))) <> array['stc-dm'] then raise exception 's1 sunny'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'pcm-b1@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'b1 sunny'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'nobody@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unknown'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'pcm-nc@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unconfirmed'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('unknown-app', 'pcm-adm@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unknown partner'; end if;
end $$;

-- 4. Schedules: an admin in Sunny gets every STC and shared L10, including the SD L10s with no day; never BCS.
do $$
declare r jsonb := public.l10_partner_meeting_schedules('ask-sunny', 'pcm-adm@example.test');
begin
  if pg_temp.keys(r) <> array['leadership', 'maintenance', 'stc-dm', 'stc-sd-one', 'stc-sd-three', 'stc-sd-two'] then raise exception 'sunny schedules: %', pg_temp.keys(r); end if;
  if (select count(*) from jsonb_array_elements(r) e where e ->> 'key' like 'stc-sd-%' and e -> 'weekday' = 'null'::jsonb) <> 3 then raise exception 'SD L10s should have no day: %', r; end if;
  if exists (select 1 from jsonb_array_elements(r) e where (e ->> 'opens_in_app')::boolean <> (e ->> 'key' not in ('leadership', 'maintenance'))) then raise exception 'schedules opens_in_app: %', r; end if;
  if pg_temp.keys(public.l10_partner_meeting_schedules('ask-bubbles', 'pcm-adm@example.test')) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance'] then raise exception 'bubbles schedules'; end if;
end $$;

-- 5. Content access is unchanged: Ask Sunny still cannot open the Leadership L10.
select pg_temp.expect_error($$ select public.l10_partner_load_meeting('ask-sunny', 'pcm-adm@example.test', 'leadership') $$, '42501');

-- 6. Setting a day from an Ask app: a hub admin sets the SD L10's weekday and time from Sunny; every reader follows.
select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'stc-sd-one', 2::smallint, '10:30'::time, 60::smallint);
do $$
declare r jsonb := pg_temp.att(public.l10_partner_calendar('ask-sunny', 'pcm-adm@example.test', '2026-11-30', '2026-12-06'));
begin
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'stc-sd-one' and e ->> 'date' = '2026-12-01' and e ->> 'start_time' = '10:30') then raise exception 'stc-sd-one not plotted on Tuesday 10:30: %', r; end if;
  if (select schedule_weekday from l10.meetings where key = 'stc-sd-one') <> 2 then raise exception 'not stored in the Hub'; end if;
end $$;
-- Not an attendee of that meeting nor an admin, not on this app's list, unknown or unconfirmed email, bad values:
-- refused, nothing changed. (Since 20261217120000 an attendee may set their meeting's time, so this uses the Leadership
-- L10, which s1 does not attend; changed on purpose.)
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-s1@example.test', 'leadership', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'bcs-dm', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-bubbles', 'pcm-adm@example.test', 'stc-dm', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'nobody@example.test', 'stc-dm', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-nc@example.test', 'stc-dm', 1::smallint, '08:00'::time, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'stc-dm', 7::smallint, null, 90::smallint) $$, '22023');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'stc-dm', 1::smallint, null, 2::smallint) $$, '22023');
do $$ begin
  if (select schedule_weekday from l10.meetings where key = 'stc-dm') <> 1 or (select schedule_time from l10.meetings where key = 'stc-dm') is not null then raise exception 'stc-dm changed by a refused call'; end if;
  if (select schedule_time from l10.meetings where key = 'leadership') <> '09:00' then raise exception 'leadership changed by a refused call'; end if;
  if (select schedule_weekday from l10.meetings where key = 'bcs-dm') <> 2 then raise exception 'bcs-dm changed by a refused call'; end if;
end $$;
-- Put the SD L10 back as it was, so the other suites see the seeded schedule.
select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'stc-sd-one', null, null, 60::smallint);
reset role;

-- 7. Grants: the readers and setter are service_role only; the internals are callable by nobody; the list is unreadable
--    to signed-in people.
set role authenticated;
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'pcm-adm@example.test', 'stc-dm', 1::smallint, null, 90::smallint) $$, '42501');
select pg_temp.expect_error($$ select public.l10_partner_calendar('ask-sunny', 'pcm-adm@example.test', '2026-11-30', '2026-12-06') $$, '42501');
select pg_temp.expect_error($$ select * from l10.partner_calendar_meetings $$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($$ select l10._partner_calendar_keys('ask-sunny') $$, '42501');
select pg_temp.expect_error($$ select l10._mark_opens_in_app('[]'::jsonb, 'ask-sunny') $$, '42501');
reset role;

\o
select 'l10_partner_calendar_meetings_test passed';
