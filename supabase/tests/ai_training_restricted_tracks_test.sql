-- A track for named people only (20270111120000_ai_training_restricted_tracks). SYNTHETIC data only: invented addresses.
-- Run by supabase/tests/run_ai_training_files_tests.sh. Every check raises on failure.
--
-- The ask (Madeline, 23 Dec 2026): "can you please ensure only [the people she named] have access to
-- the Claude training in sunny/ bubbles/ leadership hub?"
\set ON_ERROR_STOP on
\o /dev/null

-- li: a listed reader. un: an unlisted reader. ed: an editor on the list. ad: a hub admin NOT on the list.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000003a1', 'rt-listed@example.test', now()),
  ('00000000-0000-0000-0000-0000000003a2', 'rt-unlisted@example.test', now()),
  ('00000000-0000-0000-0000-0000000003a3', 'rt-editor@example.test', now()),
  ('00000000-0000-0000-0000-0000000003a4', 'rt-admin@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000003a1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000003a2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000003a3', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000003a4', 'hub_admin');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.expect_error(stmt text, code text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
end $$;

\set LI '00000000-0000-0000-0000-0000000003a1'
\set UN '00000000-0000-0000-0000-0000000003a2'
\set ED '00000000-0000-0000-0000-0000000003a3'
\set AD '00000000-0000-0000-0000-0000000003a4'

set role authenticated;
select pg_temp.as_user(:'ED');
select set_config('t.claude', public.ai_training_add_track('Claude Training', 'claude')::text, false);
select set_config('t.open', public.ai_training_add_track('Open Training', 'open')::text, false);
select set_config('t.mod', public.ai_training_save_module(null, current_setting('t.claude')::uuid, 'Module 1: Named', 'm1', false)::text, false);
select set_config('t.lesson', public.ai_training_save_lesson(null, current_setting('t.claude')::uuid, current_setting('t.mod')::uuid, 'secret', 'Named lesson', null, 'Named body', 1, 'published') ->> 'id', false);
select set_config('t.openlesson', public.ai_training_save_lesson(null, current_setting('t.open')::uuid, null, 'hello', 'Open lesson', null, 'Open body', 1, 'published') ->> 'id', false);

-- 1. The migration alone changes nothing: everyone still sees both tracks.
select pg_temp.as_user(:'UN');
select pg_temp.check(public.ai_training_catalog()::text like '%Named lesson%', 'unrestricted: everyone reads it');

-- 2. Restricted, with two people listed.
reset role;
update ai_training.tracks set restricted = true where slug = 'claude';
insert into ai_training.track_viewers (track_id, user_id) values
  (current_setting('t.claude')::uuid, :'LI'), (current_setting('t.claude')::uuid, :'ED');
set role authenticated;

-- An unlisted reader, and an unlisted hub admin: no track, module, lesson, text or submission; the open track as before.
select pg_temp.as_user(who) , pg_temp.check(public.ai_training_catalog()::text not like '%Claude Training%', 'no track: ' || who),
  pg_temp.check(public.ai_training_catalog()::text not like '%Module 1: Named%', 'no module: ' || who),
  pg_temp.check(public.ai_training_catalog()::text not like '%Named lesson%', 'no lesson: ' || who),
  pg_temp.check(public.ai_training_lesson('claude', 'secret') is null, 'no lesson text: ' || who),
  pg_temp.check(public.ai_training_lesson('open', 'hello') is not null, 'the open track still opens: ' || who),
  pg_temp.expect_error(format('select public.ai_training_submit(%L::uuid, ''t'', ''b'', null)', current_setting('t.lesson')), 'P0002')
from (values (:'UN'), (:'AD')) v(who);
select pg_temp.as_user(:'AD');
select pg_temp.check(public.ai_training_lesson_by_id(current_setting('t.lesson')::uuid) is null, 'an unlisted admin cannot open it in the editor');

-- The listed reader and the listed editor see and use it.
select pg_temp.as_user(:'LI');
select pg_temp.check(public.ai_training_catalog()::text like '%Named lesson%', 'listed: in the catalog');
select pg_temp.check(public.ai_training_lesson('claude', 'secret') #>> '{lesson,body_md}' = 'Named body', 'listed: opens the lesson');
select pg_temp.check(public.ai_training_submit(current_setting('t.lesson')::uuid, 't', 'my work', null) is not null, 'listed: submits');
select pg_temp.as_user(:'ED');
select pg_temp.check(public.ai_training_lesson_by_id(current_setting('t.lesson')::uuid) is not null, 'listed editor: edits');

-- 3. The list is closed to the API roles.
select pg_temp.expect_error($$select * from ai_training.track_viewers$$, '42501');
reset role;
