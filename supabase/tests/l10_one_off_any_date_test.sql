-- One-off dates on any day (20261220120000). SYNTHETIC data only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set time when they click on
-- that, either for a specific day or for all recurring".
\set ON_ERROR_STOP on
\o /dev/null

-- sd1, sd2: attendees of the first SD L10 (no weekly day). dm: an STC DM attendee. out: neither.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'oo-sd1@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'oo-sd2@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d3', 'oo-dm@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d4', 'oo-out@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_stc_dm');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.notes(p_who text) returns setof app.notifications language sql as $$
  select * from app.notifications where recipient = p_who::uuid and kind = 'schedule_changed' order by created_at, id $$;
create function pg_temp.days(r jsonb, k text) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'date' || ' ' || coalesce(e ->> 'start_time', '-') order by e ->> 'date'), '{}') from jsonb_array_elements(r) e where e ->> 'key' = k $$;

-- The SD L10 has no weekly day; the STC DM L10 is on Mondays at 10:00.
update l10.meetings set schedule_weekday = null, schedule_time = null, schedule_minutes = 60 where key = 'stc-sd-one';
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000d3', 'stc-dm', 1::smallint, '10:00'::time, 90::smallint);
delete from app.notifications;

-- 1. "a specific day": an attendee gives the no-day SD L10 Thu, Dec 3 at 14:00. It is on the calendar that day only; the
--    other attendee is told; the person who set it is not.
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one', '2026-12-03', '14:00'::time, null, false);
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000d2', null, '2026-11-29', '2026-12-12');
begin
  if pg_temp.days(r, 'stc-sd-one') <> array['2026-12-03 14:00'] then raise exception 'sd one-off: %', pg_temp.days(r, 'stc-sd-one'); end if;
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'stc-sd-one' and (e ->> 'one_off')::boolean and (e ->> 'minutes')::int = 60) then raise exception 'one_off / length: %', r; end if;
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000d2')) <> 1 then raise exception 'sd2 not told'; end if;
  if (select excerpt from pg_temp.notes('00000000-0000-0000-0000-0000000000d2')) <> 'Thu, Dec 3 only: from not held to 2:00 PM · 60 min' then
    raise exception 'note: %', (select excerpt from pg_temp.notes('00000000-0000-0000-0000-0000000000d2')); end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000d1')) then raise exception 'the setter was told'; end if;
end $$;

-- 2. "or for all recurring": the weekly day still works for it (Thursdays 15:00); the one-off on a Thursday then counts as
--    that date's own time, and the other Thursdays follow the weekly time.
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one', 4::smallint, '15:00'::time, 60::smallint);
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000d2', null, '2026-11-29', '2026-12-12');
begin
  if pg_temp.days(r, 'stc-sd-one') <> array['2026-12-03 14:00', '2026-12-10 15:00'] then raise exception 'weekly + one-off: %', pg_temp.days(r, 'stc-sd-one'); end if;
end $$;

-- 3. A weekly meeting moved for one week: cancel Mon Dec 7, add Tue Dec 8 at 09:00.
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d3', 'stc-dm', '2026-12-07', null, null, true);
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d3', 'stc-dm', '2026-12-08', '09:00'::time, null, false);
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000d3', null, '2026-11-30', '2026-12-14');
begin
  if pg_temp.days(r, 'stc-dm') <> array['2026-11-30 10:00', '2026-12-08 09:00', '2026-12-14 10:00'] then raise exception 'moved week: %', pg_temp.days(r, 'stc-dm'); end if;
end $$;

-- 4. Clearing or cancelling an extra date removes it.
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d3', 'stc-dm', '2026-12-08', null, null, true);
do $$ begin
  if exists (select 1 from l10.meeting_occurrences where meeting_key = 'stc-dm' and on_date = '2026-12-08') then raise exception 'cancelled extra date kept'; end if;
end $$;

-- 5. Same rules as before: someone who does not attend may not; a date is needed.
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d4', 'stc-sd-one', '2026-12-04', '09:00'::time, null, false) $$, '42501');
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d3', 'stc-sd-one', '2026-12-04', '09:00'::time, null, false) $$, '42501');
select pg_temp.expect_error($$ select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000d1', 'stc-sd-one', null, '09:00'::time, null, false) $$, '22023');

-- 6. Someone who does not attend sees the extra date by name and time only (20261218120000).
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000d4', null, '2026-12-03', '2026-12-03');
begin
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'stc-sd-one' and not (e ->> 'attending')::boolean and not e ? 'team') then raise exception 'non-attendee: %', r; end if;
end $$;

\o
select 'l10_one_off_any_date_test passed';
