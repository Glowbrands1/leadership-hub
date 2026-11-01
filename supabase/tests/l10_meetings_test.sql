-- Run against a scratch Postgres after local_supabase_stub.sql and the migrations
-- (see supabase/tests/run_l10_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'lead@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'maint@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'nobody@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'admin@example.com');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000a2', 'meeting_maintenance'),
  ('00000000-0000-0000-0000-0000000000a4', 'hub_admin');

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

-- 1. A person without the role sees nothing and cannot save.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  if (select count(*) from l10.meetings) <> 0 then raise exception 'no-role user can see meetings'; end if;
  if (select count(*) from public.l10_my_meetings()) <> 0 then raise exception 'no-role user lists meetings'; end if;
end $$;
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 0, '{}'::jsonb)$$, '42501');

-- 2. The right role sees only its own meeting.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  if (select array_agg(key) from public.l10_my_meetings()) <> array['leadership'] then
    raise exception 'leadership user sees %', (select array_agg(key) from public.l10_my_meetings());
  end if;
end $$;
select pg_temp.expect_error($$select public.l10_save_meeting('maintenance', 0, '{}'::jsonb)$$, '42501');

-- 3. Save, then save on top of the version you loaded.
do $$ declare r jsonb; begin
  r := public.l10_save_meeting('leadership', 0, '{"rocks":[1]}');
  if (r->>'version')::int <> 1 then raise exception 'first save is version 1, got %', r; end if;
  r := public.l10_save_meeting('leadership', 1, '{"rocks":[1,2]}');
  if (r->>'version')::int <> 2 then raise exception 'second save is version 2, got %', r; end if;
  if (public.l10_load_meeting('leadership')->'data'->'rocks')::text <> '[1, 2]' then raise exception 'load returns the latest data'; end if;
end $$;

-- 4. A stale save is refused and changes nothing.
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 1, '{"rocks":["lost"]}')$$, 'L1001');
do $$ begin
  if (public.l10_load_meeting('leadership')->>'version')::int <> 2 then raise exception 'stale save changed the version'; end if;
  if (public.l10_load_meeting('leadership')->'data'->'rocks')::text <> '[1, 2]' then raise exception 'stale save changed the data'; end if;
end $$;
-- nothing saved yet for another meeting: expected version must be 0.
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select pg_temp.expect_error($$select public.l10_save_meeting('bcs-dm', 3, '{}'::jsonb)$$, 'L1001');

-- 5. Unknown meeting, wrong shape, too big: 22023.
select pg_temp.expect_error($$select public.l10_save_meeting('nope', 0, '{}'::jsonb)$$, '22023');
select pg_temp.expect_error($$select public.l10_save_meeting('bcs-dm', 0, '[1]'::jsonb)$$, '22023');
select pg_temp.expect_error($$select public.l10_save_meeting('bcs-dm', 0, jsonb_build_object('x', repeat('a', 1100000)))$$, '22023');

-- 6. hub_admin sees and saves every meeting.
do $$ begin
  if (select count(*) from public.l10_my_meetings()) <> 5 then raise exception 'hub_admin should see 5 meetings'; end if;
  perform public.l10_save_meeting('maintenance', 0, '{"ok":true}');
end $$;

-- 7. History keeps every replaced version, readable only with the role, never editable.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  if (select array_agg(version) from public.l10_meeting_history('leadership')) <> array[1] then
    raise exception 'history should hold version 1, got %', (select array_agg(version) from public.l10_meeting_history('leadership'));
  end if;
  if (select count(*) from public.l10_meeting_history('maintenance')) <> 0 then raise exception 'history leaks across meetings'; end if;
end $$;
select pg_temp.expect_error($$delete from l10.meeting_state_history$$, '42501');
reset role;
select pg_temp.expect_error($$update l10.meeting_state_history set data = '{}'$$, '55000');
select pg_temp.expect_error($$delete from l10.meeting_state_history$$, '55000');

-- 7b. Deleting a person who saved a meeting still works (history keeps a plain uuid).
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
do $$ begin
  if (select count(*) from l10.meeting_state_history where meeting_key = 'leadership') <> 1 then
    raise exception 'history must survive deleting the user who saved it';
  end if;
  if (select updated_by from l10.meeting_state where meeting_key = 'leadership') is not null then
    raise exception 'meeting_state.updated_by should be cleared';
  end if;
end $$;

-- 7c. Recaps keep attendees (default empty); only service_role writes them, signed-in readers see their own meeting's.
insert into l10.meeting_recaps (meeting_key, session_id) values ('maintenance', 's-default');
insert into l10.meeting_recaps (meeting_key, session_id, attendees)
  values ('maintenance', 's-1', '[{"name":"A","rating":9}]');
do $$ begin
  if (select attendees from l10.meeting_recaps where session_id = 's-default') <> '[]'::jsonb then raise exception 'attendees defaults to []'; end if;
  if (select attendees->0->>'name' from l10.meeting_recaps where session_id = 's-1') <> 'A' then raise exception 'attendees stored'; end if;
end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  if (select count(*) from l10.meeting_recaps) <> 2 then raise exception 'maintenance user should see its 2 recaps'; end if;
end $$;
select pg_temp.expect_error($$insert into l10.meeting_recaps (meeting_key, session_id) values ('maintenance', 'x')$$, '42501');
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  if (select count(*) from l10.meeting_recaps) <> 0 then raise exception 'no-role user sees recaps'; end if;
end $$;
reset role;

-- 8. Signed-out (anon) callers get nothing.
set role anon;
select pg_temp.expect_error($$select public.l10_load_meeting('leadership')$$, '42501');
select pg_temp.expect_error($$select * from l10.meetings$$, '42501');
reset role;

-- 9. Nobody but service_role writes the tables directly.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select pg_temp.expect_error($$insert into l10.meeting_state (meeting_key, data) values ('bcs-gm', '{}')$$, '42501');
select pg_temp.expect_error($$update l10.meeting_state set data = '{}'$$, '42501');
reset role;

select 'l10 tests passed' as result;
