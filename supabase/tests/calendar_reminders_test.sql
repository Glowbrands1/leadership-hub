-- Calendar reminders tests (20261213120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every L10
-- migration (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
revoke all on app.profiles from public, anon, authenticated;

-- a, b: both in the STC DM L10 (a team). c: BCS DM only. x: an expired STC DM role.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'c@example.test'),
  ('00000000-0000-0000-0000-0000000000d4', 'x@example.test');
update auth.users set email_confirmed_at = now() - interval '30 days';
insert into app.user_roles (user_id, role, expires_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d2', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d3', 'meeting_bcs_dm', null),
  ('00000000-0000-0000-0000-0000000000d4', 'meeting_stc_dm', now() - interval '1 day');

create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected error % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false)
$$;

set role authenticated;

-- 1. a saves one private and one team reminder; Save twice (same ref) makes one.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$
declare r jsonb;
begin
  r := public.calendar_reminder_save('Order lamps', (current_date + 3), '09:30'::time, 'only_me', 'ref-private-1');
  if (r ->> 'already')::boolean then raise exception 'first save said already: %', r; end if;
  r := public.calendar_reminder_save('Order lamps', (current_date + 3), '09:30'::time, 'only_me', 'ref-private-1');
  if not (r ->> 'already')::boolean then raise exception 'second save made a copy: %', r; end if;
  perform public.calendar_reminder_save('Team huddle prep', (current_date + 4), null, 'my_team', 'ref-team-1');
  r := public.calendar_my_reminders(current_date, current_date + 10);
  if jsonb_array_length(r) <> 2 then raise exception 'a expected 2, got %', r; end if;
  if r -> 0 ->> 'start_time' <> '09:30' or not (r -> 0 ->> 'mine')::boolean then raise exception 'a first wrong: %', r; end if;
end $$;
select pg_temp.expect_error($$ select public.calendar_reminder_save('', current_date, null, 'only_me', 'r2') $$, '22023');
select pg_temp.expect_error($$ select public.calendar_reminder_save('x', current_date, null, 'everyone', 'r3') $$, '22023');
select pg_temp.expect_error($$ select public.calendar_reminder_save('x', current_date, null, 'only_me', 'bad ref!') $$, '22023');
select pg_temp.expect_error($$ select public.calendar_my_reminders(current_date, current_date + 90) $$, '22023');

-- 2. b (same L10) sees only the team reminder, named by its owner, and cannot delete it. c and x see nothing of a's.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
do $$
declare r jsonb := public.calendar_my_reminders(current_date, current_date + 10);
begin
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'title' <> 'Team huddle prep' or (r -> 0 ->> 'mine')::boolean then raise exception 'b wrong: %', r; end if;
  if public.calendar_reminder_delete((r -> 0 ->> 'id')::uuid) then raise exception 'b deleted a''s reminder'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
do $$ begin
  if jsonb_array_length(public.calendar_my_reminders(current_date, current_date + 10)) <> 0 then raise exception 'c saw a''s reminders'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
do $$ begin
  if jsonb_array_length(public.calendar_my_reminders(current_date, current_date + 10)) <> 0 then raise exception 'expired role saw team reminders'; end if;
end $$;

-- 3. a deletes the private one.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$
declare r jsonb := public.calendar_my_reminders(current_date, current_date + 10);
begin
  if not public.calendar_reminder_delete((r -> 0 ->> 'id')::uuid) then raise exception 'owner could not delete'; end if;
  if jsonb_array_length(public.calendar_my_reminders(current_date, current_date + 10)) <> 1 then raise exception 'delete did not hide it'; end if;
end $$;

-- 4. Signed out: no reading, no saving. The table itself is closed.
select set_config('request.jwt.claims', '', false);
do $$ begin
  if jsonb_array_length(public.calendar_my_reminders(current_date, current_date + 10)) <> 0 then raise exception 'signed out saw reminders'; end if;
end $$;
select pg_temp.expect_error($$ select public.calendar_reminder_save('x', current_date, null, 'only_me', 'r9') $$, '42501');
select pg_temp.expect_error($$ select * from app.calendar_reminders $$, '42501');
select pg_temp.expect_error($$ select public.calendar_partner_reminders('ask-sunny', 'a@example.test', current_date, current_date + 10) $$, '42501');
reset role;

-- 5. Partner path: by email, the same rules.
set role service_role;
do $$ begin
  if jsonb_array_length(public.calendar_partner_reminders('ask-sunny', 'B@Example.test', current_date, current_date + 10)) <> 1 then raise exception 'partner b wrong'; end if;
  if jsonb_array_length(public.calendar_partner_reminders('ask-sunny', 'nobody@example.test', current_date, current_date + 10)) <> 0 then raise exception 'partner unknown not empty'; end if;
end $$;
select pg_temp.expect_error($$ select * from app.calendar_reminders $$, '42501');
reset role;

\o
select 'calendar_reminders_test passed';
