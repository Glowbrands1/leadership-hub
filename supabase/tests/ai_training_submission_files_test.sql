-- Files attached to an AI Training submission (20261228120000_ai_training_submission_files). SYNTHETIC data only: invented
-- addresses. Run after the L10, notification and AI Training migrations (supabase/tests/run_ai_training_files_tests.sh).
-- Every check raises on failure.
--
-- The report (a manager, 7 Dec 2026): "I was not able to upload my lesson 4 through the new leadership hub." — "I can
-- see the option to submit, but I cannot attach a document." Before this migration a submission had no files at all.
\set ON_ERROR_STOP on
\o /dev/null

-- au: the author (any Hub role). ot: another person with a Hub role. rv: a named reviewer. ad: a hub admin.
-- nr: signed in with no Hub role.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000002a1', 'files-author@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a2', 'files-other@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a3', 'files-reviewer@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a4', 'files-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a5', 'files-norole@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000002a1', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000002a2', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000002a3', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000002a4', 'hub_admin');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.expect_error(stmt text, code text, words text default null) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'expected error % but the statement succeeded: %', code, stmt;
exception when others then
  if sqlstate <> code then raise exception 'expected % but got % (%): %', code, sqlstate, sqlerrm, stmt; end if;
  if words is not null and position(words in sqlerrm) = 0 then raise exception 'expected "%" in "%"', words, sqlerrm; end if;
end $$;

\set AU '00000000-0000-0000-0000-0000000002a1'
\set OT '00000000-0000-0000-0000-0000000002a2'
\set RV '00000000-0000-0000-0000-0000000002a3'
\set AD '00000000-0000-0000-0000-0000000002a4'
\set NR '00000000-0000-0000-0000-0000000002a5'

-- 1. The bucket is private, 25 MB, six types.
do $$ declare b record; begin
  select * into b from storage.buckets where id = 'ai-training-files';
  if not found then raise exception 'bucket ai-training-files missing'; end if;
  if b.public then raise exception 'bucket must be private'; end if;
  if b.file_size_limit <> 26214400 then raise exception 'limit must be 25 MB'; end if;
  if cardinality(b.allowed_mime_types) <> 6 then raise exception 'six allowed types, got %', b.allowed_mime_types; end if;
end $$;

-- 2. The path shape: the owner's folder, a random part, an allowed type, nothing that climbs out.
do $$ declare me uuid := '00000000-0000-0000-0000-0000000002a1'; begin
  if not app.ai_training_file_path_ok(me || '/k3j2h1x9ab-Lesson_4.docx', me) then raise exception 'good path refused'; end if;
  if app.ai_training_file_path_ok(me || '/k3j2h1x9ab-Lesson_4.exe', me) then raise exception 'exe accepted'; end if;
  if app.ai_training_file_path_ok('00000000-0000-0000-0000-0000000002a2/k3j2h1x9ab-Lesson_4.pdf', me) then raise exception 'another folder accepted'; end if;
  if app.ai_training_file_path_ok(me || '/x/k3j2h1x9ab-Lesson_4.pdf', me) then raise exception 'extra folder accepted'; end if;
  if app.ai_training_file_path_ok(me || '/k3j2h1x9ab-..pdf', me) then raise exception 'dot dot accepted'; end if;
  if app.ai_training_file_path_ok(me || '/k3j2h1x9ab-a b.pdf', me) then raise exception 'space accepted (names are sanitised first)'; end if;
end $$;

-- A published lesson to submit to.
set role authenticated;
select pg_temp.as_user(:'RV');
select set_config('t.track', public.ai_training_add_track('Files Track', 'files-track')::text, false);
select set_config('t.lesson', (public.ai_training_save_lesson(null, current_setting('t.track')::uuid, null, 'lesson-4',
  'Lesson 4: Build a prompt', null, 'Body', 1, 'published') ->> 'id'), false);

-- 3. Adding objects: only in your own folder, only with a Hub role, only in this bucket's shape.
select pg_temp.as_user(:'AU');
insert into storage.objects (bucket_id, name, metadata) values
  ('ai-training-files', :'AU' || '/k3j2h1x9ab-Lesson_4.docx', '{"size": 48213}'),
  ('ai-training-files', :'AU' || '/z9y8x7w6vu-Screenshot.png', '{"size": 1200}');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name) values ('ai-training-files', '%s/k3j2h1x9ab-Theirs.pdf')$$, :'OT'), '42501');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name) values ('ai-training-files', '%s/k3j2h1x9ab-Run.exe')$$, :'AU'), '42501');
select pg_temp.as_user(:'NR');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name) values ('ai-training-files', '%s/k3j2h1x9ab-Mine.pdf')$$, :'NR'), '42501');
select pg_temp.as_user(:'OT');
insert into storage.objects (bucket_id, name, metadata) values ('ai-training-files', :'OT' || '/q1w2e3r4ty-Other.pdf', '{"size": 99}');

-- Nobody updates or deletes an object through the API.
select pg_temp.as_user(:'AU');
update storage.objects set name = name || 'x' where bucket_id = 'ai-training-files';
delete from storage.objects where bucket_id = 'ai-training-files';
reset role;
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files') = 3, 'no object was changed or deleted through the API');

-- 4. Reading objects: the author sees their own, not another person's; a reviewer and a hub admin see all.
set role authenticated;
select pg_temp.as_user(:'AU');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files') = 2, 'the author reads only their own files');
select pg_temp.as_user(:'OT');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files') = 1, 'another person reads only their own');
select pg_temp.as_user(:'RV');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files') = 3, 'a reviewer reads every file');
select pg_temp.as_user(:'AD');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files') = 3, 'a hub admin reads every file');

-- 5. The report: Lesson 4 with a document attached and nothing else. Before this migration this could not be sent.
select pg_temp.as_user(:'AU');
select set_config('t.sub', public.ai_training_submit(current_setting('t.lesson')::uuid, '', '', '',
  jsonb_build_array(jsonb_build_object('name', 'Lesson 4.docx', 'path', :'AU' || '/k3j2h1x9ab-Lesson_4.docx', 'size', 1)))::text, false);
select pg_temp.check((select jsonb_array_length(j -> 'files') = 1 and j -> 'files' -> 0 ->> 'name' = 'Lesson 4.docx'
    and (j -> 'files' -> 0 ->> 'size')::int = 48213
  from jsonb_array_elements(public.ai_training_my_submissions()) j where j ->> 'id' = current_setting('t.sub')),
  'the author reads the file back, with the size Storage recorded (not the size the browser claimed)');
select pg_temp.as_user(:'RV');
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(public.ai_training_review_list('pending')) j
  where j ->> 'id' = current_setting('t.sub') and jsonb_array_length(j -> 'files') = 1), 'the reviewer sees the file in the review list');

-- 6. Refused: nothing at all, another person's file, a file never stored, six files, a bad name.
select pg_temp.as_user(:'AU');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '', '[]')$$, current_setting('t.lesson')), '22023', 'write a response, add a link or attach a file');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '', %L)$$, current_setting('t.lesson'),
  jsonb_build_array(jsonb_build_object('name', 'Other.pdf', 'path', :'OT' || '/q1w2e3r4ty-Other.pdf'))), '22023', 'could not be found');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '', %L)$$, current_setting('t.lesson'),
  jsonb_build_array(jsonb_build_object('name', 'Ghost.pdf', 'path', :'AU' || '/g9h8j7k6lm-Ghost.pdf'))), '22023', 'did not finish uploading');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '', %L)$$, current_setting('t.lesson'),
  (select jsonb_agg(jsonb_build_object('name', 'Lesson 4.docx', 'path', :'AU' || '/k3j2h1x9ab-Lesson_4.docx')) from generate_series(1, 6))), '22023', '5 files at most');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '', %L)$$, current_setting('t.lesson'),
  jsonb_build_array(jsonb_build_object('name', E'Bad\nname.docx', 'path', :'AU' || '/k3j2h1x9ab-Lesson_4.docx'))), '22023', 'cannot be used');
-- The same file listed twice is kept once.
select set_config('t.sub2', public.ai_training_submit(current_setting('t.lesson')::uuid, 'Twice', 'Text', null,
  (select jsonb_agg(jsonb_build_object('name', 'Lesson 4.docx', 'path', :'AU' || '/k3j2h1x9ab-Lesson_4.docx')) from generate_series(1, 2)))::text, false);
reset role;
select pg_temp.check((select jsonb_array_length(files) from ai_training.submissions where id = current_setting('t.sub2')::uuid) = 1, 'a file listed twice is kept once');

-- 7. Edit after "changes requested": add a second file, remove one; another person cannot edit it; approved cannot change.
set role authenticated;
select pg_temp.as_user(:'RV');
select public.ai_training_review(current_setting('t.sub')::uuid, 'changes_requested', 'Add a screenshot');
select pg_temp.as_user(:'AU');
select pg_temp.check(public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'Lesson 4', '', null, jsonb_build_array(
  jsonb_build_object('name', 'Lesson 4.docx', 'path', :'AU' || '/k3j2h1x9ab-Lesson_4.docx'),
  jsonb_build_object('name', 'Screenshot.png', 'path', :'AU' || '/z9y8x7w6vu-Screenshot.png'))), 'the author adds a file');
reset role;
select pg_temp.check((select jsonb_array_length(files) = 2 and status = 'pending' from ai_training.submissions where id = current_setting('t.sub')::uuid), 'two files, back to pending');
set role authenticated;
-- The four-argument edit (the app before this migration) keeps the files.
select pg_temp.check(public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'Lesson 4', 'Now with words', null), 'old edit');
reset role;
select pg_temp.check((select jsonb_array_length(files) = 2 from ai_training.submissions where id = current_setting('t.sub')::uuid), 'the old edit keeps the files');
set role authenticated;
select pg_temp.check(public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'Lesson 4', 'Now with words', null, jsonb_build_array(
  jsonb_build_object('name', 'Screenshot.png', 'path', :'AU' || '/z9y8x7w6vu-Screenshot.png'))), 'the author removes a file');
select pg_temp.as_user(:'OT');
select pg_temp.check(not public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'Mine now', 'x', null, '[]'), 'another person cannot edit it');
select pg_temp.as_user(:'RV');
select public.ai_training_review(current_setting('t.sub')::uuid, 'approved', 'Great');
select pg_temp.as_user(:'AU');
select pg_temp.check(not public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'Lesson 4', 'x', null, '[]'), 'approved cannot change');
reset role;
select pg_temp.check((select jsonb_array_length(files) = 1 and files -> 0 ->> 'name' = 'Screenshot.png' from ai_training.submissions where id = current_setting('t.sub')::uuid), 'one file left after removing');
-- Removing only unlists: the stored object is still there.
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'ai-training-files' and name like '%Lesson_4.docx') = 1, 'the removed file is kept in storage');

-- 8. The four-argument submit (the app before this migration) still works, with no files; text-only and link-only still work.
set role authenticated;
select pg_temp.as_user(:'OT');
select set_config('t.sub3', public.ai_training_submit(current_setting('t.lesson')::uuid, '', 'Only words', null)::text, false);
select set_config('t.sub4', public.ai_training_submit(current_setting('t.lesson')::uuid, '', '', 'https://example.test/doc', '[]')::text, false);
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', '', '')$$, current_setting('t.lesson')), '22023', 'write a response, add a link or attach a file');
reset role;
select pg_temp.check((select count(*) from ai_training.submissions where id in (current_setting('t.sub3')::uuid, current_setting('t.sub4')::uuid) and files = '[]'::jsonb) = 2, 'old submit and link-only: no files');
-- The table itself refuses more than 5 files, whoever writes.
do $$ begin
  update ai_training.submissions set files = (select jsonb_agg(jsonb_build_object('n', i)) from generate_series(1, 6) i) where id = current_setting('t.sub3')::uuid;
  raise exception 'FAILED: six files accepted by the table';
exception when check_violation then null;
end $$;

-- 9. A person with no Hub role cannot submit at all.
set role authenticated;
select pg_temp.as_user(:'NR');
select pg_temp.expect_error(format($$select public.ai_training_submit(%L, '', 'x', null, '[]')$$, current_setting('t.lesson')), '42501');
reset role;

\o
select 'ai_training_submission_files tests passed';
