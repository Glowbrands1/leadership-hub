-- Every 2 weeks (20261226120000). SYNTHETIC data only. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to
-- Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change the date and time."
\set ON_ERROR_STOP on
\o /dev/null

-- sd1, sd2: attendees of the first SD L10. out: not an attendee.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'tw-sd1@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'tw-sd2@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e4', 'tw-out@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_stc_sd_one'),
  ('00000000-0000-0000-0000-0000000000e2', 'meeting_stc_sd_one');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.days(r jsonb, k text) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'date' || ' ' || coalesce(e ->> 'start_time', '-') order by e ->> 'date'), '{}') from jsonb_array_elements(r) e where e ->> 'key' = k $$;
create function pg_temp.cal() returns jsonb language sql as $$
  select l10._calendar_as('00000000-0000-0000-0000-0000000000e2', array['stc-sd-one'], '2026-11-29', '2026-12-31') $$;
create function pg_temp.note() returns text language sql as $$
  select excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000e2' and kind = 'schedule_changed' order by created_at desc, id desc limit 1 $$;

-- Weekly on Tuesdays at 10:00 to start.
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', 2::smallint, '10:00'::time, 60::smallint);
delete from app.notifications;

-- 1. "change ... my meetings to Bi-weekly": every 2 weeks from Tue Dec 8. Only every other Tuesday is on the calendar,
--    the schedules reader says so, and the other attendee is told in words.
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', 2::smallint, '10:00'::time, 60::smallint, 2::smallint, '2026-12-08'::date);
do $$
declare s jsonb := (select e from jsonb_array_elements(l10._schedules_as('00000000-0000-0000-0000-0000000000e2', array['stc-sd-one'])) e);
begin
  if pg_temp.days(pg_temp.cal(), 'stc-sd-one') <> array['2026-12-08 10:00', '2026-12-22 10:00'] then
    raise exception 'every 2 weeks: %', pg_temp.days(pg_temp.cal(), 'stc-sd-one'); end if;
  if (s ->> 'every_weeks')::int <> 2 or s ->> 'first_date' <> '2026-12-08' then raise exception 'reader: %', s; end if;
  if pg_temp.note() <> 'Regular schedule: from Tue 10:00 AM · 60 min to every other Tue 10:00 AM · 60 min (from Dec 8)' then
    raise exception 'note: %', pg_temp.note(); end if;
end $$;

-- 2. The weeks alternate both ways from the first date (Nov 24 is on, Dec 1 and Dec 15 are off).
do $$
begin
  if not l10._on_schedule(2::smallint, 2::smallint, '2026-12-08', '2026-11-24') then raise exception 'Nov 24 should be on'; end if;
  if l10._on_schedule(2::smallint, 2::smallint, '2026-12-08', '2026-12-01') then raise exception 'Dec 1 should be off'; end if;
  if l10._on_schedule(2::smallint, 2::smallint, '2026-12-08', '2026-12-15') then raise exception 'Dec 15 should be off'; end if;
  if not l10._on_schedule(2::smallint, 1::smallint, null, '2026-12-15') then raise exception 'weekly Dec 15 should be on'; end if;
end $$;

-- 3. An off week is not a regular date: a time set on Tue Dec 15 is an extra date, and cancelling it removes it.
--    Cancelling an on week (Dec 22) hides it.
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', '2026-12-15', '13:00'::time, null, false);
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', '2026-12-22', null, null, true);
do $$
begin
  if pg_temp.days(pg_temp.cal(), 'stc-sd-one') <> array['2026-12-08 10:00', '2026-12-15 13:00'] then raise exception 'extra + cancelled: %', pg_temp.days(pg_temp.cal(), 'stc-sd-one'); end if;
end $$;
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', '2026-12-15', null, null, true);
do $$
begin
  if exists (select 1 from l10.meeting_occurrences where meeting_key = 'stc-sd-one' and on_date = '2026-12-15') then raise exception 'off-week extra not removed'; end if;
end $$;
delete from l10.meeting_occurrences where meeting_key = 'stc-sd-one';

-- 4. An app that does not know about every 2 weeks (no p_every_weeks) keeps it; moving the day moves the first date to
--    the same week (Tue Dec 8 -> Thu Dec 10).
select public.l10_partner_set_meeting_schedule('ask-sunny', 'tw-sd1@example.test', 'stc-sd-one', 4::smallint, '10:00'::time, 60::smallint);
do $$
declare m l10.meetings%rowtype;
begin
  select * into m from l10.meetings where key = 'stc-sd-one';
  if m.schedule_every_weeks <> 2 or m.schedule_first_date <> '2026-12-10' then raise exception 'kept: % %', m.schedule_every_weeks, m.schedule_first_date; end if;
  if pg_temp.days(pg_temp.cal(), 'stc-sd-one') <> array['2026-12-10 10:00', '2026-12-24 10:00'] then raise exception 'moved day: %', pg_temp.days(pg_temp.cal(), 'stc-sd-one'); end if;
end $$;

-- 5. Through the partner API with the new fields; back to every week clears the first date.
select public.l10_partner_set_meeting_schedule('ask-sunny', 'tw-sd1@example.test', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 2::smallint, '2026-12-01'::date);
do $$
begin
  if pg_temp.days(pg_temp.cal(), 'stc-sd-one') <> array['2026-12-01 09:00', '2026-12-15 09:00', '2026-12-29 09:00'] then raise exception 'partner: %', pg_temp.days(pg_temp.cal(), 'stc-sd-one'); end if;
end $$;
select public.l10_partner_set_meeting_schedule('ask-sunny', 'tw-sd1@example.test', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 1::smallint, null);
do $$
declare m l10.meetings%rowtype;
begin
  select * into m from l10.meetings where key = 'stc-sd-one';
  if m.schedule_every_weeks <> 1 or m.schedule_first_date is not null then raise exception 'weekly again: % %', m.schedule_every_weeks, m.schedule_first_date; end if;
  if array_length(pg_temp.days(pg_temp.cal(), 'stc-sd-one'), 1) <> 5 then raise exception 'weekly: %', pg_temp.days(pg_temp.cal(), 'stc-sd-one'); end if;
end $$;

-- 6. Refused: a first date not on the day, every 2 weeks without a date or a day, 3 weeks, and someone who does not attend.
select pg_temp.expect_error($$ select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 2::smallint, '2026-12-02'::date) $$, '22023');
select pg_temp.expect_error($$ select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 2::smallint, null) $$, '22023');
select pg_temp.expect_error($$ select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', null, '09:00'::time, 60::smallint, 2::smallint, '2026-12-01'::date) $$, '22023');
select pg_temp.expect_error($$ select l10._set_schedule_as('00000000-0000-0000-0000-0000000000e1', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 3::smallint, null) $$, '22023');
select pg_temp.expect_error($$ select public.l10_partner_set_meeting_schedule('ask-sunny', 'tw-out@example.test', 'stc-sd-one', 2::smallint, '09:00'::time, 60::smallint, 2::smallint, '2026-12-01'::date) $$, '42501');

\o
select 'l10_every_two_weeks_test passed';
