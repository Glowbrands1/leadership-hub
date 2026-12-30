-- The period a submission is for, and the roster the other apps read (20270112120000). SYNTHETIC data only.
-- Run by supabase/tests/run_ai_training_assignment_periods_tests.sh. Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'editor@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'reader@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000000b1', 'salon_viewer');
insert into ai_training.submissions (id, user_id, user_name, user_email, title, body, status, created_at) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'Wren Example', 'reader@example.test', 'Work', 'Text', 'pending', '2026-12-16T16:00:00Z');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false); end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;

set role authenticated;
-- A reader can do none of it, and nobody reads the table or the other apps' roster directly.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 0)$$, '42501');
select pg_temp.expect_error($$select public.ai_training_assignments('2026-09-30')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($$select * from ai_training.assignment_periods$$, '42501');
select pg_temp.expect_error($$select public.ai_training_assignment_roster()$$, '42501');
select pg_temp.expect_error($$select public.ai_training_submitters('2026-09-30')$$, '42501');

-- An editor sets it, changes it, and reads it back beside the submission's id.
select public.ai_training_assignment_add(array['Wren Example'], null, null);
select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 1);
select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 0);
select public.ai_training_assignment_period('bubbles', '00000000-0000-4000-8000-0000000000b2', '2026-11', 1);
select pg_temp.check(jsonb_array_length(public.ai_training_assignments('2026-09-30') -> 'periods') = 2, 'one row per submission');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'periods' @> '[{"submission_id": "00000000-0000-4000-8000-000000000001", "month": "2026-12", "half": 0}]', 'the last choice is kept');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'submitters' -> 0 ->> 'id' = '00000000-0000-4000-8000-000000000001', 'the submission id is sent');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-0000000000ff', '2026-12', 0)$$, 'P0002');
select pg_temp.expect_error($$select public.ai_training_assignment_period('other', '00000000-0000-4000-8000-000000000001', '2026-12', 0)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-09', 0)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 2)$$, '22023');
reset role;

-- What the other apps are sent: the roster, marks and periods, never an email or who set anything.
set role service_role;
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(public.ai_training_assignment_roster()) k) = array['marks', 'people', 'periods'], 'the roster''s parts');
select pg_temp.check(public.ai_training_assignment_roster()::text not like '%example.test%', 'no email');
select pg_temp.check(public.ai_training_submitters('2026-09-30')::text not like '%example.test%', 'no email with who submitted');
reset role;
