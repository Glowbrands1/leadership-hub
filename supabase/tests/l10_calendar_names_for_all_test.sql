-- Calendar names for everyone tests (20261218120000). SYNTHETIC data only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 27 Nov 2026, choosing "B": someone who does not attend a meeting sees it on the calendar by its name and
-- day (and time, if set) only; opening it says only "You are not an attendee of this meeting".
\set ON_ERROR_STOP on
\o /dev/null

-- att: STC DM attendee. out: a Hub account with no meeting role. adm: hub_admin.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'nf-att@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'nf-out@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'nf-adm@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000000b3', 'hub_admin');

create function pg_temp.keys(r jsonb, attending boolean) returns text[] language sql as $$
  select coalesce(array_agg(distinct e ->> 'key' order by e ->> 'key'), '{}') from jsonb_array_elements(r) e where (e ->> 'attending')::boolean = attending $$;

-- The week of Mon Nov 30: STC DM (Mon), Leadership (Mon 9:00), BCS DM and BCS GM (Tue), Maintenance (Wed).

-- 1. In Ask Sunny, an STC DM attendee: the STC DM L10 in full (attending), Leadership and Maintenance by name and day
--    only. Never a BCS meeting.
set role service_role;
do $$
declare r jsonb := public.l10_partner_calendar('ask-sunny', 'nf-att@example.test', '2026-11-30', '2026-12-06');
begin
  if pg_temp.keys(r, true) <> array['stc-dm'] then raise exception 'attending: %', r; end if;
  if pg_temp.keys(r, false) <> array['leadership', 'maintenance'] then raise exception 'name only: %', r; end if;
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' like 'bcs-%') then raise exception 'a BCS meeting in Sunny: %', r; end if;
  -- A non-attending row carries name, day and time, and nothing else about the meeting.
  if exists (select 1 from jsonb_array_elements(r) e where not (e ->> 'attending')::boolean and (e ? 'team' or e ? 'cadence' or e ? 'attendees' or e ? 'leader')) then raise exception 'too much for a non-attendee: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'leadership' and e ->> 'date' = '2026-11-30' and e ->> 'start_time' = '09:00' and e ->> 'name' = 'Leadership L10') then raise exception 'leadership name/day/time: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'stc-dm' and e ? 'team') then raise exception 'attendee row lost its team: %', r; end if;
end $$;

-- 2. Someone with a Hub account and no meeting role, and someone with no Hub account at all, both see Sunny's meetings by
--    name and day only. In Bubbles: Bubbles' meetings only.
do $$
declare r jsonb;
begin
  r := public.l10_partner_calendar('ask-sunny', 'nf-out@example.test', '2026-11-30', '2026-12-06');
  if pg_temp.keys(r, true) <> '{}' or pg_temp.keys(r, false) <> array['leadership', 'maintenance', 'stc-dm'] then raise exception 'out sunny: %', r; end if;
  r := public.l10_partner_calendar('ask-sunny', 'nobody-here@example.test', '2026-11-30', '2026-12-06');
  if pg_temp.keys(r, true) <> '{}' or pg_temp.keys(r, false) <> array['leadership', 'maintenance', 'stc-dm'] then raise exception 'no account sunny: %', r; end if;
  r := public.l10_partner_calendar('ask-bubbles', 'nf-att@example.test', '2026-11-30', '2026-12-06');
  if pg_temp.keys(r, true) <> '{}' or pg_temp.keys(r, false) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance'] then raise exception 'att bubbles: %', r; end if;
  if jsonb_array_length(public.l10_partner_calendar('unknown-app', 'nf-adm@example.test', '2026-11-30', '2026-12-06')) <> 0 then raise exception 'unknown partner'; end if;
end $$;

-- 3. An admin who attends nothing gets every meeting in full (attending).
do $$
declare r jsonb := public.l10_partner_calendar('ask-sunny', 'nf-adm@example.test', '2026-11-30', '2026-12-06');
begin
  if pg_temp.keys(r, false) <> '{}' or pg_temp.keys(r, true) <> array['leadership', 'maintenance', 'stc-dm'] then raise exception 'admin: %', r; end if;
end $$;

-- 4. The details reader is unchanged: a non-attendee gets no details of any meeting they do not attend.
do $$
declare r jsonb := public.l10_partner_meeting_schedules('ask-sunny', 'nf-out@example.test');
begin
  if jsonb_array_length(r) <> 0 then raise exception 'details for a non-attendee: %', r; end if;
  if (select array_agg(e ->> 'key') from jsonb_array_elements(public.l10_partner_meeting_schedules('ask-sunny', 'nf-att@example.test')) e) <> array['stc-dm'] then raise exception 'att details'; end if;
end $$;
reset role;

-- 5. The Hub's own calendar: every meeting, attending marked; a person with no meeting role sees them all by name and day.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', false);
do $$
declare r jsonb := public.l10_my_calendar('2026-11-30', '2026-12-06');
begin
  if pg_temp.keys(r, true) <> '{}' then raise exception 'out attends something: %', r; end if;
  if pg_temp.keys(r, false) <> array['bcs-dm', 'bcs-gm', 'leadership', 'maintenance', 'stc-dm'] then raise exception 'hub out: %', r; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', false);
do $$
declare r jsonb := public.l10_my_calendar('2026-11-30', '2026-12-06');
begin
  if pg_temp.keys(r, true) <> array['stc-dm'] then raise exception 'hub att: %', r; end if;
end $$;
reset role;

\o
select 'l10_calendar_names_for_all_test passed';
