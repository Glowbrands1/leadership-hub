-- Recap notes and to-do counts (20261205120000). SYNTHETIC data only. Run after local_supabase_stub.sql and every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- n1: STC DM member (can sign in). n2: no role.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'notes1@example.test', now() - interval '30 days'),
  ('00000000-0000-0000-0000-0000000000e2', 'notes2@example.test', now() - interval '30 days');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000e1', 'meeting_stc_dm');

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

-- 0. Only the new signatures exist (no ambiguous overloads), with the same grants as before.
do $$ begin
  if to_regprocedure('public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb)') is not null
     or to_regprocedure('public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb)') is not null
     or to_regprocedure('l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb)') is not null then
    raise exception 'an old end-meeting signature is still there';
  end if;
  if not has_function_privilege('authenticated', 'public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute') then raise exception 'authenticated lost l10_end_meeting'; end if;
  if has_function_privilege('anon', 'public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute') then raise exception 'anon can end a meeting'; end if;
  if not has_function_privilege('service_role', 'public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute') then raise exception 'service_role lost the partner end'; end if;
  if has_function_privilege('authenticated', 'public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute')
     or has_function_privilege('anon', 'public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute') then
    raise exception 'the partner end is open to a signed-in or anonymous caller';
  end if;
  if has_function_privilege('authenticated', 'l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute')
     or has_function_privilege('service_role', 'l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)', 'execute') then
    raise exception 'the internal body is callable';
  end if;
end $$;

-- 1. An old caller (eight arguments, no notes) still works: the recap is saved with no notes.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.l10_end_meeting('stc-dm', 'S-old', 'Old way', 8, 600, '[]', '[]', '[]');
-- 2. Notes are saved; an empty string is stored as null.
select public.l10_end_meeting('stc-dm', 'S-notes', 'Cascade', 9, 600, '[]', '[]', '[]', 'Talked about the schedule');
select public.l10_end_meeting('stc-dm', 'S-empty', '', null, 600, '[]', '[]', '[]', '');
-- The member reads them back through the list.
do $$ declare n text; begin
  select notes into n from public.l10_list_recaps('stc-dm', 50) where session_id = 'S-notes';
  if n is distinct from 'Talked about the schedule' then raise exception 'listed notes: %', n; end if;
end $$;
-- 3. Someone without the meeting's role is refused, and nothing is written.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_error($q$select public.l10_end_meeting('stc-dm', 'S-no', '', null, 0, '[]', '[]', '[]', 'x')$q$, '42501');
-- 4. Notes count toward the 256 KB limit.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect_error(format('select public.l10_end_meeting(%L, %L, %L, null, 0, %L, %L, %L, %L)', 'stc-dm', 'S-big', '', '[]', '[]', '[]', repeat('x', 262145)), '22023');
reset role;
do $$ begin
  if (select notes from l10.meeting_recaps where session_id = 'S-old') is not null then raise exception 'an old call saved notes'; end if;
  if (select notes from l10.meeting_recaps where session_id = 'S-notes') is distinct from 'Talked about the schedule' then raise exception 'notes not saved'; end if;
  if (select notes from l10.meeting_recaps where session_id = 'S-empty') is not null then raise exception 'empty notes not stored as null'; end if;
  if exists (select 1 from l10.meeting_recaps where session_id in ('S-no', 'S-big')) then raise exception 'a refused call saved a recap'; end if;
end $$;

-- 5. Ending a meeting the scheduled job already auto-saved replaces that recap, notes included.
insert into l10.meeting_recaps (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, auto_saved)
values ('stc-dm', 'S-auto', '', null, 0, 0, '[]', '[]', '[]', true);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.l10_end_meeting('stc-dm', 'S-auto', 'Ended after all', 7, 900, '[]', '[]', '[]', 'Notes at the end');
-- Before 20270104120000 a recap someone saved on purpose was never changed by a later End; since then the later End
-- replaces it, notes included (End -> Resume -> End). Changed on purpose; checked below for whichever rule is installed.
select public.l10_end_meeting('stc-dm', 'S-notes', 'Again', 9, 600, '[]', '[]', '[]', 'Overwrite attempt');
reset role;
do $$ begin
  if (select notes from l10.meeting_recaps where session_id = 'S-auto') is distinct from 'Notes at the end' or (select auto_saved from l10.meeting_recaps where session_id = 'S-auto') then
    raise exception 'the auto-saved recap was not replaced with the notes';
  end if;
  if (select notes from l10.meeting_recaps where session_id = 'S-notes') is distinct from (case when exists (select 1 from pg_proc where proname = '_end_meeting_as' and prosrc like '%the latest End%') then 'Overwrite attempt' else 'Talked about the schedule' end) then
    raise exception 'S-notes after a later End: %', (select notes from l10.meeting_recaps where session_id = 'S-notes');
  end if;
end $$;

-- 6. The partner path (Ask Sunny, STC DM L10) saves notes too, and an old ten-argument partner call still works.
set role service_role;
select public.l10_partner_end_meeting('ask-sunny', 'notes1@example.test', 'stc-dm', 'S-partner', 'Cascade', 8, 600, '[]', '[]', '[]', 'From Ask Sunny');
select public.l10_partner_end_meeting('ask-sunny', 'notes1@example.test', 'stc-dm', 'S-partner-old', 'Cascade', 8, 600, '[]', '[]', '[]');
select pg_temp.expect_error($q$select public.l10_partner_end_meeting('ask-sunny', 'notes2@example.test', 'stc-dm', 'S-p-no', '', null, 0, '[]', '[]', '[]', 'x')$q$, '42501');
do $$ declare n text; begin
  select notes into n from public.l10_partner_list_recaps('ask-sunny', 'notes1@example.test', 'stc-dm', 50) where session_id = 'S-partner';
  if n is distinct from 'From Ask Sunny' then raise exception 'partner-listed notes: %', n; end if;
end $$;
reset role;
do $$ begin
  if (select notes from l10.meeting_recaps where session_id = 'S-partner-old') is not null then raise exception 'an old partner call saved notes'; end if;
  if exists (select 1 from l10.meeting_recaps where session_id = 'S-p-no') then raise exception 'a refused partner call saved a recap'; end if;
end $$;

-- 7. To-do counts: saved when both are given; old recaps and callers that leave them out keep null; a half pair or a
--    count out of range is refused.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select public.l10_end_meeting('stc-dm', 'S-todos', '', null, 600, '[]', '[]', '[]', null, 3, 4);
select pg_temp.expect_error($q$select public.l10_end_meeting('stc-dm', 'S-half', '', null, 0, '[]', '[]', '[]', null, 3, null)$q$, '22023');
select pg_temp.expect_error($q$select public.l10_end_meeting('stc-dm', 'S-over', '', null, 0, '[]', '[]', '[]', null, 5, 4)$q$, '22023');
select pg_temp.expect_error($q$select public.l10_end_meeting('stc-dm', 'S-neg', '', null, 0, '[]', '[]', '[]', null, -1, 4)$q$, '22023');
-- 8. Solved issues may be stored with their owners (objects) as well as plain titles (older recaps); both are kept as sent.
select public.l10_end_meeting('stc-dm', 'S-owners', '', null, 600, '[]', '[]', '[{"title":"Door","owner":"Avery Quill"},"Old style title"]', null, 0, 0);
reset role;
set role service_role;
select public.l10_partner_end_meeting('ask-sunny', 'notes1@example.test', 'stc-dm', 'S-p-todos', '', null, 60, '[]', '[]', '[{"title":"Sign","owner":"Bo Lark"}]', 'n', 1, 2);
reset role;
do $$ begin
  if (select (todos_done, todos_total) from l10.meeting_recaps where session_id = 'S-todos') is distinct from (3, 4) then raise exception 'to-do counts not saved'; end if;
  if (select (todos_done, todos_total) from l10.meeting_recaps where session_id = 'S-notes') is distinct from (null::integer, null::integer) then raise exception 'a call without counts saved some'; end if;
  if exists (select 1 from l10.meeting_recaps where session_id in ('S-half', 'S-over', 'S-neg')) then raise exception 'a bad count saved a recap'; end if;
  if (select resolved_issues from l10.meeting_recaps where session_id = 'S-owners') <> '[{"title":"Door","owner":"Avery Quill"},"Old style title"]'::jsonb then raise exception 'solved issues with owners not kept'; end if;
  if (select (todos_done, todos_total, resolved_issues->0->>'owner') from l10.meeting_recaps where session_id = 'S-p-todos') is distinct from (1, 2, 'Bo Lark'::text) then raise exception 'partner counts or owners not saved'; end if;
end $$;

\o
select 'l10 recap notes tests passed';
