-- Meeting schedule + calendar tests (20261212120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every
-- L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- Since 20261218120000 the calendar readers also list, by name and day only, the meetings a person does not attend
-- (attending false; the owner, 27 Nov 2026, "B"). These checks are about the meetings the person attends, so they read
-- the attending rows (pg_temp.att); l10_calendar_names_for_all_test.sql covers the rest. Changed on purpose.
create function pg_temp.att(r jsonb) returns jsonb language sql as $att$
  select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(r) e where coalesce((e ->> 'attending')::boolean, true) $att$;

create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
revoke all on app.profiles from public, anon, authenticated;

-- s1: STC DM member. b1: BCS DM member. lo: Leadership only. adm: hub_admin. nc: STC DM member, never confirmed.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'b1@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'lo@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'adm@example.test'),
  ('00000000-0000-0000-0000-0000000000c5', 'nc@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days' where email <> 'nc@example.test';
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_bcs_dm'),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c4', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c5', 'meeting_stc_dm');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

-- 1. Seeded from the cadence text; nothing guessed. The runner applies every migration first, so the STC DM and
-- Maintenance L10s are on Bloom Growth's days here (20261215120000 moved them from the seeded Tuesday and Thursday, on
-- purpose).
do $$ begin
  if (select schedule_weekday from l10.meetings where key = 'leadership') <> 1 then raise exception 'leadership is not Monday'; end if;
  if (select to_char(schedule_time, 'HH24:MI') from l10.meetings where key = 'leadership') <> '09:00' then raise exception 'leadership is not 9:00'; end if;
  if (select schedule_weekday from l10.meetings where key = 'stc-dm') <> 1 then raise exception 'stc-dm is not Monday'; end if;
  if (select schedule_weekday from l10.meetings where key = 'bcs-gm') <> 2 then raise exception 'bcs-gm is not Tuesday'; end if;
  if (select schedule_weekday from l10.meetings where key = 'maintenance') <> 3 then raise exception 'maintenance is not Wednesday'; end if;
  if (select schedule_minutes from l10.meetings where key = 'stc-dm') <> 90 then raise exception 'stc-dm minutes'; end if;
  if (select schedule_time from l10.meetings where key = 'stc-dm') is not null then raise exception 'stc-dm time was guessed'; end if;
  if exists (select 1 from l10.meetings where key like 'stc-sd-%' and schedule_weekday is not null) then raise exception 'SD weekday was guessed'; end if;
  if (select cadence from l10.meetings where key = 'stc-dm') <> 'Mondays · 90 min' then raise exception 'cadence not Bloom''s'; end if;
end $$;

-- 2. The Hub's own reader: only the person's meetings, every weekly occurrence in range.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', false);
do $$
declare r jsonb := pg_temp.att(public.l10_my_calendar('2026-11-30', '2026-12-13'));
begin
  -- Mon 30 Nov and Mon 7 Dec, stc-dm only (Mondays since 20261215120000).
  if jsonb_array_length(r) <> 2 then raise exception 's1 expected 2 occurrences, got %', r; end if;
  if r -> 0 ->> 'key' <> 'stc-dm' or r -> 0 ->> 'date' <> '2026-11-30' or r -> 1 ->> 'date' <> '2026-12-07' then raise exception 's1 wrong: %', r; end if;
  if r -> 0 ? 'data' or r -> 0 ? 'description' then raise exception 'calendar returned meeting content: %', r; end if;
  if r -> 0 ->> 'start_time' is not null then raise exception 'stc-dm time should be unset: %', r; end if;
end $$;
-- Range limits.
select pg_temp.expect_error($$ select public.l10_my_calendar('2026-12-10', '2026-12-01') $$, '22023');
select pg_temp.expect_error($$ select public.l10_my_calendar('2026-01-01', '2026-06-01') $$, '22023');
-- Not an admin and not an attendee of that meeting: cannot set its schedule. (Since 20261217120000 a meeting's attendees
-- may set its time, the owner, 27 Nov 2026, so this now uses a meeting s1 does not attend; changed on purpose.
-- l10_meeting_time_edits_test.sql covers an attendee's edit.)
select pg_temp.expect_error($$ select public.l10_set_meeting_schedule('bcs-dm', 2::smallint, '10:00'::time, 90::smallint) $$, '42501');
reset role;

-- 3. Admin sees every meeting and can set a schedule.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}', false);
select public.l10_set_meeting_schedule('stc-dm', 2::smallint, '10:00'::time, 90::smallint);
select public.l10_set_meeting_schedule('stc-sd-one', 3::smallint, '13:30'::time, 60::smallint);
select pg_temp.expect_error($$ select public.l10_set_meeting_schedule('nope', 2::smallint, null, null) $$, '22023');
select pg_temp.expect_error($$ select public.l10_set_meeting_schedule('stc-dm', 9::smallint, null, null) $$, '22023');
do $$
declare r jsonb := pg_temp.att(public.l10_my_calendar('2026-11-30', '2026-12-06'));
begin
  -- Mon leadership, Tue stc-dm (set to Tuesday just above)/bcs-dm/bcs-gm, Wed stc-sd-one and maintenance.
  if jsonb_array_length(r) <> 6 then raise exception 'admin expected 6, got %', r; end if;
  if r -> 0 ->> 'key' <> 'leadership' then raise exception 'not ordered by date: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'stc-dm' and e ->> 'start_time' = '10:00') then raise exception 'stc-dm time not set: %', r; end if;
end $$;
reset role;

-- 4. Partner reader: allowlist AND role; unknown or unconfirmed email -> empty; never another company's meeting.
set role service_role;
do $$
declare r jsonb;
begin
  r := pg_temp.att(public.l10_partner_calendar('ask-sunny', 'S1@Example.test ', '2026-11-30', '2026-12-06'));
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'key' <> 'stc-dm' then raise exception 'sunny s1: %', r; end if;
  -- Admin through Ask Sunny: Sunny's meetings (stc-dm, and stc-sd-one now that it has a weekday) plus, since
  -- 20261216120000 (the owner, 27 Nov 2026: "plot the calendar pls for all meetings"), the shared Leadership and
  -- Maintenance L10s. Changed on purpose; l10_partner_calendar_meetings_test.sql covers the new list.
  r := pg_temp.att(public.l10_partner_calendar('ask-sunny', 'adm@example.test', '2026-11-30', '2026-12-06'));
  if (select array_agg(e ->> 'key' order by e ->> 'key') from jsonb_array_elements(r) e) <> array['leadership', 'maintenance', 'stc-dm', 'stc-sd-one'] then raise exception 'sunny admin: %', r; end if;
  -- Ask Bubbles never sees an STC meeting, even for an admin.
  r := pg_temp.att(public.l10_partner_calendar('ask-bubbles', 'adm@example.test', '2026-11-30', '2026-12-06'));
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' like 'stc-%') then raise exception 'bubbles saw STC: %', r; end if;
  -- Plus the shared Leadership and Maintenance L10s since 20261216120000 (changed on purpose, as above).
  if (select array_agg(e ->> 'key' order by e ->> 'key') from jsonb_array_elements(r) e) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance'] then raise exception 'bubbles admin: %', r; end if;
  -- An STC member via Ask Bubbles: nothing. Leadership-only via Ask Sunny: the Leadership L10 since 20261216120000
  -- (it was nothing while only openable meetings were shown; changed on purpose).
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-bubbles', 's1@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'bubbles s1 not empty'; end if;
  if (select array_agg(distinct e ->> 'key') from jsonb_array_elements(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'lo@example.test', '2026-11-30', '2026-12-06'))) e) <> array['leadership'] then raise exception 'sunny lo should see leadership only'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'nobody@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unknown not empty'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('ask-sunny', 'nc@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unconfirmed not empty'; end if;
  if jsonb_array_length(pg_temp.att(public.l10_partner_calendar('unknown-app', 'adm@example.test', '2026-11-30', '2026-12-06'))) <> 0 then raise exception 'unknown partner not empty'; end if;
end $$;
select pg_temp.expect_error($$ select public.l10_partner_calendar('ask-sunny', 's1@example.test', '2026-01-01', '2026-06-01') $$, '22023');
reset role;

-- 5. Grants: the partner reader is service_role only; the internal body is callable by nobody.
set role authenticated;
select pg_temp.expect_error($$ select public.l10_partner_calendar('ask-sunny', 's1@example.test', '2026-11-30', '2026-12-06') $$, '42501');
select pg_temp.expect_error($$ select l10._calendar_as(null, null, '2026-11-30', '2026-12-06') $$, '42501');
reset role;
set role anon;
select pg_temp.expect_error($$ select public.l10_my_calendar('2026-11-30', '2026-12-06') $$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($$ select l10._calendar_as(null, null, '2026-11-30', '2026-12-06') $$, '42501');
reset role;

\o
select 'l10_meeting_schedule_test passed';
