-- A bell for each AI Training submission waiting for review (20261227120000_ai_training_submission_notify). SYNTHETIC data
-- only: invented addresses. Run after the L10, notification and AI Training migrations
-- (supabase/tests/run_ai_training_notify_tests.sh). Every check raises on failure.
--
-- Pau, 3 Dec 2026: "she should get notified too in the leadership hub". Before this migration a submission made no note
-- at all (and app.notifications could not hold one: every note had to belong to a meeting).
\set ON_ERROR_STOP on
\o /dev/null

-- rv: a named reviewer (ai_training_editor). mu: a named reviewer who switched these notes off. ad: a hub admin who is
-- not a named reviewer (can review, is not notified). sb: the person who submits (any Hub role). rv2: a second named
-- reviewer whose role is later removed.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000001a1', 'notify-reviewer@example.test', now()),
  ('00000000-0000-0000-0000-0000000001a2', 'notify-muted@example.test', now()),
  ('00000000-0000-0000-0000-0000000001a3', 'notify-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000001a4', 'notify-submitter@example.test', now()),
  ('00000000-0000-0000-0000-0000000001a5', 'notify-reviewer2@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000001a1', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000001a2', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000001a3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000001a4', 'meeting_stc_dm'),
  ('00000000-0000-0000-0000-0000000001a5', 'ai_training_editor');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.notes(uid text) returns bigint language sql as $$
  select count(*) from app.notifications where recipient = uid::uuid and kind = 'ai_training_submission'
$$;

\set RV '00000000-0000-0000-0000-0000000001a1'
\set MU '00000000-0000-0000-0000-0000000001a2'
\set AD '00000000-0000-0000-0000-0000000001a3'
\set SB '00000000-0000-0000-0000-0000000001a4'
\set RV2 '00000000-0000-0000-0000-0000000001a5'

-- A published lesson to submit to; the muted reviewer switches the kind off.
set role authenticated;
select pg_temp.as_user(:'RV');
select set_config('t.track', public.ai_training_add_track('Notify Track', 'notify-track')::text, false);
select set_config('t.lesson', (public.ai_training_save_lesson(null, current_setting('t.track')::uuid, null, 'notify-lesson',
  'Lesson 1: Notify me', null, 'Body', 1, 'published') ->> 'id'), false);
select pg_temp.as_user(:'MU');
select pg_temp.check((public.notification_prefs_get() ->> 'ai_training_submission')::boolean, 'the kind is on by default');
select public.notification_prefs_set('ai_training_submission', false);

-- 1. A submission notifies each named reviewer once: not the muted one, not a hub admin who is not named, not the author.
select pg_temp.as_user(:'SB');
select set_config('t.sub', public.ai_training_submit(current_setting('t.lesson')::uuid, null, 'My work', null)::text, false);
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 1, 'the named reviewer gets one note');
select pg_temp.check(pg_temp.notes(:'RV2') = 1, 'the second named reviewer gets one note');
select pg_temp.check(pg_temp.notes(:'MU') = 0, 'a reviewer who switched it off gets none');
select pg_temp.check(pg_temp.notes(:'AD') = 0, 'a hub admin who is not a named reviewer gets none');
select pg_temp.check(pg_temp.notes(:'SB') = 0, 'the author gets none');

-- 2. The reviewer's bell shows it: no meeting, "AI Training" as its place, the lesson's title, the author's name.
set role authenticated;
select pg_temp.as_user(:'RV');
select pg_temp.check(public.notifications_unread_count() = 1, 'the bell counts it');
select pg_temp.check((select count(*) = 1 from public.notifications_list(50, false) n
  where n.kind = 'ai_training_submission' and n.meeting_key = '' and n.meeting_name = 'AI Training'
    and n.item_id = current_setting('t.sub') and n.excerpt = 'Lesson 1: Notify me' and n.actor_name is not null),
  'the list shows it with no meeting, AI Training, the lesson title and the author');
reset role;
-- The partner API (Ask Sunny / Ask Bubbles) passes meeting keys: it never sees an AI Training note.
select pg_temp.check((select count(*) from l10._notifications_list_as(:'RV'::uuid, 50, false, array['leadership'])) = 0,
  'the partner API never returns an AI Training note');
select pg_temp.check(l10._notifications_unread_count_as(:'RV'::uuid, array['leadership']) = 0,
  'the partner count never includes an AI Training note');

-- 3. Reviewing does not notify; "changes requested" then the author's edit sends it back: the unread note folds (count 2).
set role authenticated;
select pg_temp.as_user(:'RV');
select public.ai_training_review(current_setting('t.sub')::uuid, 'changes_requested', 'Add a link');
select pg_temp.as_user(:'SB');
select pg_temp.check(public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'My work', 'More', 'https://example.test/x'), 'author edits');
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 1 and (select count from app.notifications where recipient = :'RV'::uuid
  and kind = 'ai_training_submission') = 2, 'a re-sent submission folds into the unread note');

-- Read, then sent back again: a new note.
set role authenticated;
select pg_temp.as_user(:'RV');
select public.notifications_mark_all_read();
select pg_temp.check(public.notifications_unread_count() = 0, 'marked read');
select public.ai_training_review(current_setting('t.sub')::uuid, 'changes_requested', 'One more thing');
select pg_temp.as_user(:'SB');
select public.ai_training_edit_submission(current_setting('t.sub')::uuid, 'My work', 'Done', null);
select pg_temp.as_user(:'RV');
select pg_temp.check(public.notifications_unread_count() = 1, 'sent back after reading: a new note');
select public.ai_training_review(current_setting('t.sub')::uuid, 'approved', 'Great');
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 2, 'approving notifies nobody');

-- 4. A reviewer whose role is removed no longer sees the note.
delete from app.user_roles where user_id = :'RV2'::uuid;
set role authenticated;
select pg_temp.as_user(:'RV2');
select pg_temp.check(public.notifications_unread_count() = 0, 'no role, no note in the count');
select pg_temp.check((select count(*) from public.notifications_list(50, false)) = 0, 'no role, no note in the list');
reset role;

-- 5. Meeting notes still need a meeting; only an AI Training note may have none.
do $$
begin
  insert into app.notifications (recipient, kind, meeting_key) values ('00000000-0000-0000-0000-0000000001a1', 'mention', null);
  raise exception 'FAILED: a meeting note without a meeting was accepted';
exception when check_violation then null;
end $$;
do $$
begin
  insert into app.notifications (recipient, kind, meeting_key) values ('00000000-0000-0000-0000-0000000001a1', 'ai_training_submission', 'leadership');
  raise exception 'FAILED: an AI Training note with a meeting was accepted';
exception when check_violation or foreign_key_violation then null;
end $$;

\o
select 'ai_training_submission_notify tests passed';
