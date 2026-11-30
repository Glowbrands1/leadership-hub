-- AI Training tests (20261225120000). SYNTHETIC data only. Run after local_supabase_stub.sql and the migrations
-- (supabase/tests/run_ai_training_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- e1 ai_training_editor, a1 hub_admin, r1 a reader (any other role), r2 a second reader, n1 no role, x1 an expired role.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'editor@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'reader@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'reader2@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'nobody@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d1', 'expired@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'unconfirmed-editor@example.test', null);
insert into app.roles (role, description) values ('meeting_stc_dm', 'test meeting role') on conflict do nothing;
insert into app.user_roles (user_id, role, expires_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'ai_training_editor', null),
  ('00000000-0000-0000-0000-0000000000a1', 'hub_admin', null),
  ('00000000-0000-0000-0000-0000000000b1', 'salon_viewer', null),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_stc_dm', null),
  ('00000000-0000-0000-0000-0000000000d1', 'salon_viewer', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000d2', 'ai_training_editor', null);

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
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;

\set E '00000000-0000-0000-0000-0000000000e1'
\set A '00000000-0000-0000-0000-0000000000a1'
\set R '00000000-0000-0000-0000-0000000000b1'
\set R2 '00000000-0000-0000-0000-0000000000b2'
\set N '00000000-0000-0000-0000-0000000000c1'
\set X '00000000-0000-0000-0000-0000000000d1'

-- 1. Tables are closed to the API roles.
set role authenticated;
select pg_temp.expect_error($$select * from ai_training.lessons$$, '42501');
reset role;
set role anon;
select pg_temp.expect_error($$select public.ai_training_catalog()$$, '42501');
reset role;

-- 2. Who: no role / expired role cannot read; any role reads; only editors (and hub admins) edit.
set role authenticated;
select pg_temp.as_user(:'N');
select pg_temp.check((public.ai_training_whoami() ->> 'can_read')::boolean = false, 'no role cannot read');
select pg_temp.expect_error($$select public.ai_training_catalog()$$, '42501');
select pg_temp.as_user(:'X');
select pg_temp.expect_error($$select public.ai_training_catalog()$$, '42501');
select pg_temp.as_user(:'R2');
select pg_temp.check((public.ai_training_whoami() ->> 'can_read')::boolean and not (public.ai_training_whoami() ->> 'can_edit')::boolean, 'meetings-only reader reads, cannot edit');
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'tracks') = 0, 'starts empty');
select pg_temp.expect_error($$select public.ai_training_add_track('Example Track', 'example-track')$$, '42501');
select pg_temp.as_user(:'A');
select pg_temp.check((public.ai_training_whoami() ->> 'can_edit')::boolean, 'hub admin edits');

-- 3. An editor builds the program: a track, a module, an archive module, a published, a draft and an archived lesson.
select pg_temp.as_user(:'E');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
insert into ids select 'track', public.ai_training_add_track('Example Track', 'example-track');
select pg_temp.expect_error($$select public.ai_training_add_track('Example Track', 'example-track')$$, '23505');
insert into ids select 'mod', public.ai_training_save_module(null, (select v from ids where k = 'track'), 'Module 1: Example', 'module-1-example', false);
insert into ids select 'archive', public.ai_training_save_module(null, (select v from ids where k = 'track'), 'Archive', 'archive', true);
insert into ids select 'pub', (public.ai_training_save_lesson(null, (select v from ids where k = 'track'), (select v from ids where k = 'mod'), 'example-lesson', 'Example lesson', 'A summary', '# Learn', 1, 'published') ->> 'id')::uuid;
insert into ids select 'draft', (public.ai_training_save_lesson(null, (select v from ids where k = 'track'), (select v from ids where k = 'mod'), 'example-draft', 'Example draft', null, 'draft body', 2, 'draft') ->> 'id')::uuid;
insert into ids select 'old', (public.ai_training_save_lesson(null, (select v from ids where k = 'track'), (select v from ids where k = 'archive'), 'example-old', 'Example old', null, 'old body', null, 'published') ->> 'id')::uuid;
select pg_temp.expect_error($$select public.ai_training_save_lesson(null, (select v from ids where k = 'track'), null, 'example-lesson', 'Clash', null, '', null, 'draft')$$, '23505');
select pg_temp.expect_error($$select public.ai_training_save_lesson(null, (select v from ids where k = 'track'), null, 'x', 'X', null, '', null, 'live')$$, '22023');
select public.ai_training_save_page('policy', 'AI Access & Use Policy', 'Example policy text');
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'lessons') = 3, 'editor sees all three lessons');
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'modules') = 2, 'editor sees the archive module');
-- Publishing again does not count as first published; publishing a draft does.
select pg_temp.check((public.ai_training_save_lesson((select v from ids where k = 'pub'), (select v from ids where k = 'track'), (select v from ids where k = 'mod'), 'example-lesson', 'Example lesson', 'A summary', '# Learn more', 1, 'published') ->> 'first_published')::boolean = false, 'republish is not first');

-- 4. A reader sees only the published, non-archive program; drafts and archived lessons read as missing.
select pg_temp.as_user(:'R');
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'lessons') = 1, 'reader sees one lesson');
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'modules') = 1, 'reader does not see the archive');
select pg_temp.check(public.ai_training_lesson('example-track', 'example-lesson') -> 'lesson' ->> 'body_md' = '# Learn more', 'reader opens the lesson');
select pg_temp.check(public.ai_training_lesson('example-track', 'example-draft') is null, 'draft hidden');
select pg_temp.check(public.ai_training_lesson('example-track', 'example-old') is null, 'archive hidden');
select pg_temp.check(public.ai_training_pages() -> 0 ->> 'title' = 'AI Access & Use Policy', 'reader reads the pages');
select pg_temp.expect_error($$select public.ai_training_lesson_by_id((select v from ids where k = 'pub'))$$, '42501');
select pg_temp.expect_error($$select public.ai_training_review_list('all')$$, '42501');
select pg_temp.expect_error($$select public.ai_training_save_page('policy', 'x', 'y')$$, '42501');
select pg_temp.expect_error($$select public.ai_training_delete_lesson((select v from ids where k = 'pub'))$$, '42501');

-- 5. Submissions: only to visible lessons, need a response or a link, name and email come from the account.
select pg_temp.expect_error($$select public.ai_training_submit((select v from ids where k = 'draft'), '', 'x', null)$$, 'P0002');
select pg_temp.expect_error($$select public.ai_training_submit((select v from ids where k = 'pub'), '', '  ', '')$$, '22023');
select pg_temp.expect_error($$select public.ai_training_submit((select v from ids where k = 'pub'), '', '', 'javascript:alert(1)')$$, '22023');
insert into ids select 'sub', public.ai_training_submit((select v from ids where k = 'pub'), '', 'My response', 'https://example.test/doc');
select pg_temp.check(public.ai_training_my_submissions() -> 0 ->> 'title' = 'Example lesson', 'title defaults to the lesson');
select pg_temp.check(public.ai_training_my_submissions() -> 0 ->> 'status' = 'pending', 'starts pending');
select pg_temp.check(public.ai_training_my_submissions() -> 0 ->> 'track_slug' = 'example-track', 'carries the lesson link');
-- Someone else cannot see or edit it.
select pg_temp.as_user(:'R2');
select pg_temp.check(jsonb_array_length(public.ai_training_my_submissions()) = 0, 'private to its author');
select pg_temp.check(public.ai_training_edit_submission((select v from ids where k = 'sub'), 'Hijack', 'x', null) = false, 'cannot edit another person''s');

-- 6. Review: editor sees everybody's, approves; the author can no longer edit an approved one.
select pg_temp.as_user(:'E');
select pg_temp.check(public.ai_training_review_list('pending') -> 0 ->> 'user_name' = 'reader@example.test', 'reviewer sees the submitter');
select public.ai_training_review((select v from ids where k = 'sub'), 'changes_requested', 'Add an example');
select pg_temp.as_user(:'R');
select pg_temp.check(public.ai_training_my_submissions() -> 0 ->> 'feedback' = 'Add an example', 'author reads feedback');
select pg_temp.check(public.ai_training_edit_submission((select v from ids where k = 'sub'), 'Second try', 'Better', null), 'author edits after changes requested');
select pg_temp.check(public.ai_training_my_submissions() -> 0 ->> 'status' = 'pending', 'an edit goes back to review');
select pg_temp.as_user(:'E');
select public.ai_training_review((select v from ids where k = 'sub'), 'approved', 'Great');
select pg_temp.check(public.ai_training_review_list('approved') -> 0 ->> 'reviewed_by_name' = 'editor@example.test', 'reviewer recorded');
select pg_temp.as_user(:'R');
select pg_temp.check(public.ai_training_edit_submission((select v from ids where k = 'sub'), 'Third', 'x', null) = false, 'approved is final');

-- 7. Reordering and deleting (editors).
select pg_temp.as_user(:'E');
select public.ai_training_move_lesson((select v from ids where k = 'draft'), 'up');
reset role;
select pg_temp.check((select l.sort_order < p.sort_order from ai_training.lessons l, ai_training.lessons p where l.id = (select v from ids where k = 'draft') and p.id = (select v from ids where k = 'pub')), 'moved up');
set role authenticated;
select public.ai_training_delete_lesson((select v from ids where k = 'draft'));
select pg_temp.check(jsonb_array_length(public.ai_training_catalog() -> 'lessons') = 2, 'deleted');
reset role;

-- 8. Publishing from Ask Sunny / Ask Bubbles: service role only, editor by email, clashes refused, atomic.
set role authenticated;
select pg_temp.as_user(:'E');
select pg_temp.expect_error($$select public.ai_training_sync_receive('editor@example.test', '{}')$$, '42501');
reset role;
set role service_role;
do $$
declare res jsonb;
  b jsonb := jsonb_build_object(
    'tracks', jsonb_build_array(jsonb_build_object('id', '11111111-1111-1111-1111-111111111111', 'slug', 'sibling-track', 'title', 'Sibling Track', 'sort_order', 5)),
    'modules', jsonb_build_array(jsonb_build_object('id', '22222222-2222-2222-2222-222222222222', 'track_id', '11111111-1111-1111-1111-111111111111', 'slug', 'm1', 'title', 'Module 1', 'sort_order', 1, 'admin_only', false)),
    'lessons', jsonb_build_array(jsonb_build_object('id', '33333333-3333-3333-3333-333333333333', 'track_id', '11111111-1111-1111-1111-111111111111', 'module_id', '22222222-2222-2222-2222-222222222222',
      'slug', 'synced-lesson', 'title', 'Synced lesson', 'summary', null, 'body_md', 'Body', 'week_number', 1, 'sort_order', 1, 'status', 'published', 'published_at', null)),
    'pages', jsonb_build_array(jsonb_build_object('key', 'announcement', 'title', 'Announcement', 'body_md', 'Hello')));
begin
  res := public.ai_training_sync_receive('reader@example.test', b);
  if (res ->> 'status')::int <> 403 then raise exception 'non-editor should be refused: %', res; end if;
  res := public.ai_training_sync_receive('unconfirmed-editor@example.test', b);
  if (res ->> 'status')::int <> 403 then raise exception 'unconfirmed account should be refused: %', res; end if;
  res := public.ai_training_sync_receive('ADMIN@example.test ', b);
  if not (res ->> 'ok')::boolean then raise exception 'hub admin publish should work: %', res; end if;
  if res -> 'newly_published' <> '["33333333-3333-3333-3333-333333333333"]'::jsonb then raise exception 'first publish should be fresh: %', res; end if;
  -- Again: not fresh, and the Hub's own track name is kept.
  update ai_training.tracks set title = 'Hub name' where id = '11111111-1111-1111-1111-111111111111';
  res := public.ai_training_sync_receive('editor@example.test', b);
  if res -> 'newly_published' <> '[]'::jsonb then raise exception 'second publish should not be fresh: %', res; end if;
  if (select title from ai_training.tracks where id = '11111111-1111-1111-1111-111111111111') <> 'Hub name' then raise exception 'track name should stay the Hub''s'; end if;
  -- A different lesson already using the web address: refused, nothing written.
  res := public.ai_training_sync_receive('editor@example.test', jsonb_build_object(
    'modules', jsonb_build_array(jsonb_build_object('id', '44444444-4444-4444-4444-444444444444', 'track_id', '11111111-1111-1111-1111-111111111111', 'slug', 'm2', 'title', 'Module 2', 'sort_order', 2, 'admin_only', false)),
    'lessons', jsonb_build_array(jsonb_build_object('id', '55555555-5555-5555-5555-555555555555', 'track_id', '11111111-1111-1111-1111-111111111111', 'module_id', null,
      'slug', 'synced-lesson', 'title', 'Other', 'status', 'draft'))));
  if (res ->> 'status')::int <> 409 then raise exception 'clash should be 409: %', res; end if;
  if exists (select 1 from ai_training.modules where id = '44444444-4444-4444-4444-444444444444') then raise exception 'a refused change must write nothing'; end if;
  -- A bad value: 400, nothing written.
  res := public.ai_training_sync_receive('editor@example.test', jsonb_build_object(
    'lessons', jsonb_build_array(jsonb_build_object('id', 'not-a-uuid', 'track_id', '11111111-1111-1111-1111-111111111111', 'slug', 'x', 'title', 'X'))));
  if (res ->> 'status')::int <> 400 then raise exception 'bad value should be 400: %', res; end if;
end $$;
reset role;

-- 9. The synced lesson reads like any other.
set role authenticated;
select pg_temp.as_user(:'R');
select pg_temp.check(public.ai_training_lesson('sibling-track', 'synced-lesson') -> 'lesson' ->> 'title' = 'Synced lesson', 'synced lesson visible');
reset role;

\o
select 'ai_training tests passed';
