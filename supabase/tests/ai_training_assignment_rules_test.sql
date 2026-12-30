-- Extensions, weekly people and the change history (20270113120000). SYNTHETIC data only.
-- Run by supabase/tests/run_ai_training_assignment_rules_tests.sh. Every check raises on failure.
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
insert into ai_training.assignment_people (id, name) values
  ('00000000-0000-4000-8000-0000000000a1', 'Wren Example'), ('00000000-0000-4000-8000-0000000000a2', 'Tilda Example');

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
create function pg_temp.latest() returns jsonb language sql as $$ select public.ai_training_assignments('2026-09-30') -> 'changes' -> 0 $$;

set role authenticated;
-- A reader changes nothing, and nobody reads the history table directly.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, 'done', null, null, null)$$, '42501');
select pg_temp.expect_error($$select public.ai_training_assignment_person('00000000-0000-4000-8000-0000000000a1', 'week', null)$$, '42501');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 0, null)$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error($$select * from ai_training.assignment_changes$$, '42501');
select pg_temp.expect_error($$delete from ai_training.assignment_changes$$, '42501');

-- More time keeps the day it was asked for, the new due date and who approved it; the editor, when nobody is named.
select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, 'extended', '2026-12-14', '2026-12-20', 'Pat Approver');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'marks' @> '[{"month": "2026-12", "half": 0, "state": "extended", "requested_on": "2026-12-14", "due_on": "2026-12-20", "approved_by": "Pat Approver"}]', 'the extension is kept');
select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 1, null, 'extended', '2026-12-28', '2027-01-05', '  ');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'marks' @> '[{"half": 1, "approved_by": "editor@example.test"}]', 'the editor approved it');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, 'extended', '2026-12-14', '2026-12-15', null)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 1, null, 'extended', '2026-12-14', '2026-12-31', null)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, 'extended', null, '2026-12-20', null)$$, '22023');

-- Done keeps it, clearing removes it, and each change says who, what it was and what it became.
select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, 'done', null, null, null);
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'marks' @> '[{"half": 0, "state": "done", "due_on": "2026-12-20"}]', 'done keeps the extension');
select pg_temp.check(pg_temp.latest() @> '{"what": "mark", "by_name": "editor@example.test", "person_name": "Wren Example", "month": "2026-12", "half": 0, "before": {"state": "extended"}, "after": {"state": "done"}}', 'the change is written down');
select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', '2026-12', 0, null, null, null, null, null);
select pg_temp.check(pg_temp.latest() -> 'before' ->> 'state' = 'done' and pg_temp.latest() ->> 'after' is null, 'clearing is written down');
-- The code before this one still marks through its own function, and that is written down too.
select public.ai_training_assignment_mark('00000000-0000-4000-8000-0000000000a1', '2026-11', 0, 'done');
select pg_temp.check(pg_temp.latest() @> '{"month": "2026-11", "after": {"state": "done"}}', 'the older function is written down');
select public.ai_training_assignment_mark('00000000-0000-4000-8000-0000000000a1', '2026-11', 0, 'done');
select pg_temp.check(jsonb_array_length(public.ai_training_assignments('2026-09-30') -> 'changes') = 7, 'saving the same thing again is not a change');

-- A weekly person has weeks, not halves.
select public.ai_training_assignment_person('00000000-0000-4000-8000-0000000000a2', 'week', '2026-12-07');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'people' @> '[{"name": "Tilda Example", "cadence": "week", "start_date": "2026-12-07"}, {"name": "Wren Example", "cadence": "half"}]', 'the cadence is sent');
select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a2', null, null, '2026-12-21', 'extended', '2026-12-26', '2026-12-30', null);
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'week_marks' @> '[{"week": "2026-12-21", "state": "extended", "due_on": "2026-12-30"}]', 'the week is kept');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a2', null, null, '2026-12-22', 'done', null, null, null)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a2', '2026-12', 0, null, 'done', null, null, null)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a1', null, null, '2026-12-21', 'done', null, null, null)$$, '22023');
select pg_temp.expect_error($$select public.ai_training_assignment_set('00000000-0000-4000-8000-0000000000a2', '2026-12', 0, '2026-12-21', 'done', null, null, null)$$, '22023');

-- A submission's period is a half or a week.
select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', '2026-12', 0, null);
select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', null, null, '2026-12-14');
select pg_temp.check(public.ai_training_assignments('2026-09-30') -> 'periods' = '[{"submission_id": "00000000-0000-4000-8000-000000000001", "month": null, "half": null, "week": "2026-12-14"}]', 'the week replaces the half');
select pg_temp.check(pg_temp.latest() @> '{"what": "period", "submission_id": "00000000-0000-4000-8000-000000000001", "before": {"month": "2026-12"}, "after": {"week": "2026-12-14"}}', 'the period is written down');
select pg_temp.expect_error($$select public.ai_training_assignment_period('hub', '00000000-0000-4000-8000-000000000001', null, null, null)$$, '22023');

-- Removing someone keeps what they had.
select public.ai_training_assignment_remove('00000000-0000-4000-8000-0000000000a2');
select pg_temp.check(pg_temp.latest() @> '{"what": "person", "person_name": "Tilda Example", "before": {"cadence": "week", "week_marks": [{"week": "2026-12-21"}]}}' and pg_temp.latest() ->> 'after' is null, 'a removal is written down once, with the marks');
reset role;

-- The other apps get the list, never who changed it.
set role service_role;
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(public.ai_training_assignment_roster()) k) = array['marks', 'people', 'periods', 'week_marks'], 'the roster''s parts');
reset role;
