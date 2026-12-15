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
  -- Every meeting (five until the STC SD L10s were added, 17 Nov 2026).
  if (select count(*) from public.l10_my_meetings()) <> (select count(*) from l10.meetings) or (select count(*) from l10.meetings) < 5 then raise exception 'hub_admin should see every meeting'; end if;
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

-- 7d. Ending a meeting: role, validation, idempotence, listing.
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a5', 'second-lead@example.com');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a5', 'meeting_leadership');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',8,60,'[]','[]','[]')$$, '42501');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.expect_error($$select public.l10_end_meeting('maintenance','S1','c',8,60,'[]','[]','[]')$$, '42501');
select pg_temp.expect_error($$select public.l10_end_meeting('nope','S1','c',8,60,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','','c',8,60,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership',repeat('x',65),'c',8,60,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',11,60,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',0.5,60,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',8,-1,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',8,86401,'[]','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',8,60,'{}','[]','[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1','c',8,60,'[]',null,'[]')$$, '22023');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S1',repeat('x',262200),8,60,'[]','[]','[]')$$, '22023');
do $$ declare a jsonb; b jsonb; begin
  a := public.l10_end_meeting('leadership', 'S1', 'cascade text', 9.5, 3600,
    '[{"name":"A","rating":9},{"name":"B","rating":10}]', '[{"text":"open"}]', '["solved one"]');
  if (a->>'created')::boolean is not true then raise exception 'first end creates the recap: %', a; end if;
  if (select attendee_count from l10.meeting_recaps where session_id = 'S1') <> 2 then raise exception 'attendee_count comes from the attendees list'; end if;
  b := public.l10_end_meeting('leadership', 'S1', 'changed', 1, 1, '[]', '[]', '[]');
  if (select count(*) from l10.meeting_recaps where meeting_key = 'leadership' and session_id = 'S1') <> 1 then raise exception 'one recap per session'; end if;
  -- Changed on purpose by 20270104120000 (Pau, 15 Dec 2026): a meeting that was ended can be resumed and ended again,
  -- so with that migration a second End replaces the recap (same row). Before it, a second End was a no-op.
  if exists (select 1 from pg_proc where proname = '_end_meeting_as' and prosrc like '%the latest End%') then
    if (b->>'created')::boolean is not true or (b->>'replaced')::boolean is not true or b->>'id' <> a->>'id' then raise exception 'second end replaces the same recap: % %', a, b; end if;
    if (select cascade from l10.meeting_recaps where session_id = 'S1') <> 'changed' then raise exception 'the second End is the recap kept'; end if;
  else
    if (b->>'created')::boolean is not false or b->>'id' <> a->>'id' then raise exception 'second end is a no-op that returns the same recap: % %', a, b; end if;
    if (select cascade from l10.meeting_recaps where session_id = 'S1') <> 'cascade text' then raise exception 'the second call must not overwrite'; end if;
  end if;
end $$;
-- listing: newest first, limited, and only the meetings the person may open.
do $$ begin
  perform public.l10_end_meeting('leadership', 'S2', '', null, 0, '[]', '[]', '[]');
  if (select array_agg(session_id order by held_at desc) from public.l10_list_recaps('leadership')) <> array['S2','S1'] then
    raise exception 'recaps list newest first, got %', (select array_agg(session_id) from public.l10_list_recaps('leadership'));
  end if;
  if (select count(*) from public.l10_list_recaps(null, 1)) <> 1 then raise exception 'limit applies'; end if;
  if (select count(*) from public.l10_list_recaps('maintenance')) <> 0 then raise exception 'no recaps from a meeting without the role'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  if (select count(*) from public.l10_list_recaps()) <> 0 then raise exception 'no-role user sees recaps'; end if;
end $$;
reset role;
set role anon;
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','S9','',8,0,'[]','[]','[]')$$, '42501');
select pg_temp.expect_error($$select * from public.l10_list_recaps()$$, '42501');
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

-- 10. Role paths through the same public functions the pages call (data.server.ts): hub_admin, an STC DM member, no role.
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a6', 'stc-member@example.com');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a6', 'meeting_stc_dm');
set role authenticated;

-- the STC DM member
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
do $$ declare saved jsonb; ended jsonb; begin
  if (select array_agg(key) from public.l10_my_meetings()) <> array['stc-dm'] then raise exception 'stc member lists only stc-dm'; end if;
  if public.l10_load_meeting('stc-dm') is not null then raise exception 'nothing saved yet reads as null'; end if;
  if public.l10_load_meeting('leadership') is not null then raise exception 'another meeting reads as null, never data'; end if;
  saved := public.l10_save_meeting('stc-dm', 0, '{"issues":[]}');
  if (saved->>'version')::int <> 1 then raise exception 'stc member saves its own meeting'; end if;
  ended := public.l10_end_meeting('stc-dm', 'ROLE-1', 'x', 8, 60, '[]', '[]', '[]');
  if (ended->>'created')::boolean is not true then raise exception 'stc member ends its own meeting'; end if;
  if (select array_agg(distinct meeting_key) from public.l10_list_recaps()) <> array['stc-dm'] then raise exception 'stc member sees only stc-dm recaps'; end if;
  if (select count(*) from public.l10_meeting_history('stc-dm')) <> 0 then raise exception 'history empty after the first save'; end if;
end $$;
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 2, '{}'::jsonb)$$, '42501');
select pg_temp.expect_error($$select public.l10_end_meeting('leadership','ROLE-2','',8,0,'[]','[]','[]')$$, '42501');
select pg_temp.expect_error($$select public.l10_save_meeting('stc-dm', 0, '{}'::jsonb)$$, 'L1001'); -- stale: already version 1

-- a person with no role
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  if (select count(*) from public.l10_my_meetings()) <> 0 then raise exception 'no-role lists nothing'; end if;
  if public.l10_load_meeting('stc-dm') is not null then raise exception 'no-role loads nothing'; end if;
  if (select count(*) from public.l10_list_recaps()) <> 0 then raise exception 'no-role sees no recaps'; end if;
end $$;
select pg_temp.expect_error($$select public.l10_save_meeting('stc-dm', 1, '{}'::jsonb)$$, '42501');
select pg_temp.expect_error($$select public.l10_end_meeting('stc-dm','ROLE-3','',8,0,'[]','[]','[]')$$, '42501');

-- a hub admin sees and ends every meeting
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
do $$ begin
  if (select count(*) from public.l10_my_meetings()) <> (select count(*) from l10.meetings) then raise exception 'hub_admin lists every meeting'; end if;
  if (public.l10_load_meeting('stc-dm')->>'version')::int <> 1 then raise exception 'hub_admin reads stc-dm'; end if;
  perform public.l10_end_meeting('bcs-gm', 'ROLE-4', '', null, 0, '[]', '[]', '[]');
  if (select count(distinct meeting_key) from public.l10_list_recaps(null, 200)) < 3 then raise exception 'hub_admin lists recaps of every meeting'; end if;
end $$;
reset role;

select 'l10 tests passed' as result;
