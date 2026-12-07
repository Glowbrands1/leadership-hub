-- A Hub bell for AI Training work submitted in Ask Sunny or Ask Bubbles (20261229120000_ai_training_remote_notify).
-- SYNTHETIC data only: invented addresses. Run after the L10, notification and AI Training migrations
-- (supabase/tests/run_ai_training_files_tests.sh). Every check raises on failure.
--
-- Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub. can you
-- ensure these are all connected?"
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000002b1', 'remote-reviewer@example.test', now()),
  ('00000000-0000-0000-0000-0000000002b2', 'remote-muted@example.test', now()),
  ('00000000-0000-0000-0000-0000000002b3', 'remote-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000002b4', 'remote-member@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000002b1', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000002b2', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000002b3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000002b4', 'meeting_stc_dm');
insert into app.notification_prefs (user_id, kind, enabled) values ('00000000-0000-0000-0000-0000000002b2', 'ai_training_submission', false);

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.notes(uid text) returns bigint language sql as $$
  select count(*) from app.notifications where recipient = uid::uuid and kind = 'ai_training_submission'
$$;
create function pg_temp.raises(stmt text, code text) returns boolean language plpgsql as $$
begin execute stmt; return false; exception when others then return sqlstate = code; end $$;

\set RV '00000000-0000-0000-0000-0000000002b1'
\set MU '00000000-0000-0000-0000-0000000002b2'
\set AD '00000000-0000-0000-0000-0000000002b3'
\set MB '00000000-0000-0000-0000-0000000002b4'
\set SUB '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f'

-- 1. Only the service role may ring it: not a signed-in person, not anon.
set role authenticated;
select pg_temp.check(pg_temp.raises($$select public.ai_training_notify_remote('sunny', '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f', 'Lesson 21', 'Dana Whitlock')$$, '42501'), 'a signed-in person cannot call it');
reset role;
set role anon;
select pg_temp.check(pg_temp.raises($$select public.ai_training_notify_remote('sunny', '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f', 'Lesson 21', 'Dana Whitlock')$$, '42501'), 'anon cannot call it');
reset role;

-- 2. An Ask Sunny submission rings each named reviewer once (not the muted one, not a hub admin who is not named, not a member).
set role service_role;
select pg_temp.check(public.ai_training_notify_remote('sunny', :'SUB', 'Lesson 21: Prompts', 'Dana Whitlock') = 1, 'one note made');
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 1, 'the named reviewer gets one note');
select pg_temp.check(pg_temp.notes(:'MU') = 0, 'a reviewer who switched it off gets none');
select pg_temp.check(pg_temp.notes(:'AD') = 0, 'a hub admin who is not a named reviewer gets none');
select pg_temp.check(pg_temp.notes(:'MB') = 0, 'a member gets none');
select pg_temp.check((select item_id = 'sunny:' || :'SUB' and meeting_key is null and excerpt = 'Lesson 21: Prompts' and actor_name = 'Dana Whitlock' and actor_id is null
  from app.notifications where recipient = :'RV'::uuid), 'the note names the app, the lesson and who sent it');

-- 3. The bell shows it (the same list the bell reads), with "AI Training" as its place.
select pg_temp.check((select count(*) from l10._notifications_list_as(:'RV'::uuid, 50, false, null) where item_id = 'sunny:' || :'SUB') = 1, 'the bell lists it');

-- 4. A re-send while unread folds into the same note; once read, a re-send makes a new one.
set role service_role;
select public.ai_training_notify_remote('sunny', :'SUB', 'Lesson 21: Prompts', 'Dana Whitlock');
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 1 and (select count from app.notifications where recipient = :'RV'::uuid) = 2, 'a re-send folds in (count 2)');
update app.notifications set read_at = now() where recipient = :'RV'::uuid;
set role service_role;
select public.ai_training_notify_remote('sunny', :'SUB', 'Lesson 21: Prompts', 'Dana Whitlock');
reset role;
select pg_temp.check(pg_temp.notes(:'RV') = 2, 'after it was read, a re-send is a new note');

-- 5. The same id from Ask Bubbles is a different note; nonsense is refused.
set role service_role;
select public.ai_training_notify_remote('bubbles', :'SUB', '', '');
select pg_temp.check(pg_temp.raises($$select public.ai_training_notify_remote('elsewhere', '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f', 'x', 'y')$$, '22023'), 'an unknown app is refused');
select pg_temp.check(pg_temp.raises($$select public.ai_training_notify_remote('sunny', 'not-an-id', 'x', 'y')$$, '22023'), 'a bad id is refused');
reset role;
select pg_temp.check((select excerpt = 'AI Training' and actor_name is null from app.notifications where item_id = 'bubbles:' || :'SUB'), 'Ask Bubbles note, with a fallback title');
select pg_temp.check(pg_temp.notes(:'RV') = 3, 'three notes in all');

\o
select 'ai_training_remote_notify_test: all checks passed';
