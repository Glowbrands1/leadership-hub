-- Tracker tests (20261127120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every migration
-- (supabase/tests/run_l10_tracker_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- t1 hub_admin, t2 leadership member, t3 maintenance member only, t4 no role.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 't1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 't2@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 't3@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 't4@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_maintenance');
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Test Admin');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

\set A '00000000-0000-0000-0000-0000000000c1'
\set L '00000000-0000-0000-0000-0000000000c2'
\set M '00000000-0000-0000-0000-0000000000c3'
\set N '00000000-0000-0000-0000-0000000000c4'

-- 1. Nothing saved yet: readers get null; others are refused.
set role authenticated;
select pg_temp.as_user(:'L');
do $$ begin if public.l10_tracker_load() is not null then raise exception 'empty tracker should load as null'; end if; end $$;
select pg_temp.as_user(:'M');
select pg_temp.expect_error($$select public.l10_tracker_load()$$, '42501');
select pg_temp.as_user(:'N');
select pg_temp.expect_error($$select public.l10_tracker_load()$$, '42501');

-- 2. Only a hub admin saves; a leadership member can read but not save.
select pg_temp.as_user(:'L');
select pg_temp.expect_error($$select public.l10_tracker_save(0, '{"measurables":[]}')$$, '42501');
select pg_temp.as_user(:'A');
do $$ begin
  if (public.l10_tracker_save(0, '{"measurables":[{"id":"m1","name":"Example measurable A"}]}') ->> 'version')::int <> 1 then raise exception 'first save should be version 1'; end if;
  if (public.l10_tracker_save(1, '{"measurables":[{"id":"m1","name":"Example measurable A","annualTarget":10}]}') ->> 'version')::int <> 2 then raise exception 'second save should be version 2'; end if;
end $$;

-- 3. Stale saves are refused and change nothing; bad documents are refused.
select pg_temp.expect_error($$select public.l10_tracker_save(1, '{"x":1}')$$, 'L1001');
select pg_temp.expect_error($$select public.l10_tracker_save(0, '{"x":1}')$$, 'L1001');
select pg_temp.expect_error($$select public.l10_tracker_save(2, '[1,2]')$$, '22023');
select pg_temp.expect_error($$select public.l10_tracker_save(2, null)$$, '22023');
select pg_temp.expect_error($$select public.l10_tracker_save(2, jsonb_build_object('big', repeat('x', 1100000)))$$, '22023');

-- 4. Readers see the latest version, the history (names, never emails) and any old version.
select pg_temp.as_user(:'L');
do $$ declare d jsonb; n int; nm text; begin
  d := public.l10_tracker_load();
  if (d ->> 'version')::int <> 2 or d #>> '{data,measurables,0,annualTarget}' <> '10' then raise exception 'load: %', d; end if;
  select count(*) into n from public.l10_tracker_history_list();
  if n <> 2 then raise exception 'history should list 2 versions, got %', n; end if;
  select saved_by_name into nm from public.l10_tracker_history_list() where version = 2;
  if nm is distinct from 'Test Admin' then raise exception 'saver name: %', nm; end if;
  if exists (select 1 from public.l10_tracker_history_list() where saved_by_name like '%@%') then raise exception 'an email leaked'; end if;
  if (select is_current from public.l10_tracker_history_list() where version = 2) is not true then raise exception 'v2 should be current'; end if;
  if public.l10_tracker_history_get(1) #>> '{measurables,0,annualTarget}' is not null then raise exception 'v1 should be the old document'; end if;
  if public.l10_tracker_history_get(2) #>> '{measurables,0,annualTarget}' <> '10' then raise exception 'v2 via history_get'; end if;
  if public.l10_tracker_history_get(99) is not null then raise exception 'missing version should be null'; end if;
end $$;
select pg_temp.as_user(:'M');
select pg_temp.expect_error($$select * from public.l10_tracker_history_list()$$, '42501');
select pg_temp.expect_error($$select public.l10_tracker_history_get(1)$$, '42501');

-- 5. Restore = an admin saves an old version on top of the current one; the history keeps everything.
select pg_temp.as_user(:'A');
do $$ begin
  perform public.l10_tracker_save(2, public.l10_tracker_history_get(1));
  if (public.l10_tracker_load() #>> '{data,measurables,0,annualTarget}') is not null then raise exception 'restore did not bring v1 back'; end if;
  if (select count(*) from public.l10_tracker_history_list()) <> 3 then raise exception 'restore should add a version'; end if;
end $$;

-- 6. Tables are closed to the API roles; history is append-only even for the service role.
select pg_temp.expect_error($$select * from l10.tracker_state$$, '42501');
select pg_temp.expect_error($$select * from l10.tracker_history$$, '42501');
reset role;
set role anon;
select pg_temp.expect_error($$select public.l10_tracker_load()$$, '42501');
reset role;
set role service_role;
select pg_temp.expect_error($$update l10.tracker_history set data = '{}'$$, '42501');
reset role;
select pg_temp.expect_error($$delete from l10.tracker_history$$, '55000');
select pg_temp.expect_error($$update l10.tracker_history set data = '{}'$$, '55000');

-- 7. No role grants and no data: the migration added no user_roles rows (only the 3 above).
do $$ begin if (select count(*) from app.user_roles) <> 3 then raise exception 'roles changed'; end if; end $$;

\o
select 'tracker tests passed';
