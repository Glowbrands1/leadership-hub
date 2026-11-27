-- Meeting details tests (20261215120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- s1: STC DM member. b1: BCS DM member. adm: hub_admin. nc: STC DM member, never confirmed.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'b1@example.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'adm@example.test'),
  ('00000000-0000-0000-0000-0000000000d5', 'nc@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days' where email <> 'nc@example.test';
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000d4', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000d5', 'meeting_stc_dm');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

-- 1. Bloom Growth's days: STC DM on Monday, Maintenance on Wednesday; the others as seeded.
do $$ begin
  if (select schedule_weekday from l10.meetings where key = 'stc-dm') <> 1 then raise exception 'stc-dm is not Monday'; end if;
  if (select cadence from l10.meetings where key = 'stc-dm') <> 'Mondays · 90 min' then raise exception 'stc-dm cadence'; end if;
  if (select schedule_weekday from l10.meetings where key = 'maintenance') <> 3 then raise exception 'maintenance is not Wednesday'; end if;
  if (select cadence from l10.meetings where key = 'maintenance') <> 'Wednesdays · 60 min' then raise exception 'maintenance cadence'; end if;
  if (select schedule_weekday from l10.meetings where key = 'bcs-dm') <> 2 then raise exception 'bcs-dm moved'; end if;
  if (select schedule_weekday from l10.meetings where key = 'leadership') <> 1 then raise exception 'leadership moved'; end if;
end $$;

-- 2. The Hub's own reader: only the person's meetings, with a null weekday for a meeting with no day set.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', false);
do $$
declare r jsonb := public.l10_my_meeting_schedules();
begin
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'key' <> 'stc-dm' then raise exception 's1 expected stc-dm only: %', r; end if;
  if (r -> 0 ->> 'weekday')::int <> 1 or r -> 0 ->> 'tz' <> 'America/Chicago' or (r -> 0 ->> 'minutes')::int <> 90 then raise exception 's1 schedule: %', r; end if;
  if r -> 0 ->> 'start_time' is not null then raise exception 'stc-dm time should be unset: %', r; end if;
  if r -> 0 ? 'data' or r -> 0 ? 'description' or r -> 0 ? 'members' then raise exception 'schedules returned more than the schedule: %', r; end if;
end $$;
reset role;

-- 3. An admin sees every meeting, including the SD L10s with no day set.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated"}', false);
do $$
declare r jsonb := public.l10_my_meeting_schedules();
begin
  if jsonb_array_length(r) <> (select count(*) from l10.meetings) then raise exception 'admin expected every meeting: %', r; end if;
  if (select count(*) from jsonb_array_elements(r) e where e ->> 'key' like 'stc-sd-%' and e -> 'weekday' = 'null'::jsonb) <> 3 then raise exception 'SD L10s should have no day: %', r; end if;
end $$;
-- After the admin sets a day and time, the reader shows it.
select public.l10_set_meeting_schedule('stc-sd-two', 4::smallint, '14:00'::time, 60::smallint);
do $$
declare e jsonb := (select x from jsonb_array_elements(public.l10_my_meeting_schedules()) x where x ->> 'key' = 'stc-sd-two');
begin
  if (e ->> 'weekday')::int <> 4 or e ->> 'start_time' <> '14:00' then raise exception 'stc-sd-two not set: %', e; end if;
end $$;
reset role;

-- 4. Partner reader: allowlist AND role; unknown or unconfirmed email -> empty; never another company's meeting.
set role service_role;
do $$
declare r jsonb;
begin
  r := public.l10_partner_meeting_schedules('ask-sunny', 'S1@Example.test ');
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'key' <> 'stc-dm' then raise exception 'sunny s1: %', r; end if;
  r := public.l10_partner_meeting_schedules('ask-sunny', 'adm@example.test');
  -- Since 20261216120000 (the owner, 27 Nov 2026: "plot the calendar pls for all meetings") the list is the allowlist
  -- plus the calendar-only Leadership and Maintenance L10s, which open in the Hub (opens_in_app false). Changed on
  -- purpose; l10_partner_calendar_meetings_test.sql covers it.
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' not in (select meeting_key from l10.partner_meetings where partner_id = 'ask-sunny' union select meeting_key from l10.partner_calendar_meetings where partner_id = 'ask-sunny')) then raise exception 'sunny admin off its lists: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'leadership' and (e ->> 'opens_in_app')::boolean = false) then raise exception 'sunny leadership should show, opened in the Hub: %', r; end if;
  r := public.l10_partner_meeting_schedules('ask-bubbles', 'adm@example.test');
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' like 'stc-%') then raise exception 'bubbles saw STC: %', r; end if;
  if (select array_agg(e ->> 'key' order by e ->> 'key') from jsonb_array_elements(r) e) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance'] then raise exception 'bubbles admin: %', r; end if;
  if jsonb_array_length(public.l10_partner_meeting_schedules('ask-bubbles', 's1@example.test')) <> 0 then raise exception 'bubbles s1 not empty'; end if;
  if jsonb_array_length(public.l10_partner_meeting_schedules('ask-sunny', 'nobody@example.test')) <> 0 then raise exception 'unknown not empty'; end if;
  if jsonb_array_length(public.l10_partner_meeting_schedules('ask-sunny', 'nc@example.test')) <> 0 then raise exception 'unconfirmed not empty'; end if;
  if jsonb_array_length(public.l10_partner_meeting_schedules('unknown-app', 'adm@example.test')) <> 0 then raise exception 'unknown partner not empty'; end if;
end $$;
reset role;

-- 5. Grants: the partner reader is service_role only; the internal body is callable by nobody.
set role authenticated;
select pg_temp.expect_error($$ select public.l10_partner_meeting_schedules('ask-sunny', 's1@example.test') $$, '42501');
select pg_temp.expect_error($$ select l10._schedules_as(null, null) $$, '42501');
reset role;
set role anon;
select pg_temp.expect_error($$ select public.l10_my_meeting_schedules() $$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($$ select l10._schedules_as(null, null) $$, '42501');
reset role;

\o
select 'l10_meeting_details_test passed';
