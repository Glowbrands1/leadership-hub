-- A hub admin's quiet bell (20270101120000_notifications_admin_quiet_bell). SYNTHETIC data only: invented addresses.
-- Run after every L10, notification and AI Training migration (supabase/tests/run_ai_training_notify_tests.sh). Every
-- check raises on failure.
--
-- Paulyne, 14 Dec 2026: "for all admin except paulyne cut the bell down to mentions and to-do adds only, with no
-- termination, IDS or update notices", then of colleagues' notes: "dont hide", of AI Training homework:
-- "exception is the homework pls", and of an admin's bell: "for them it should only show mentions".
\set ON_ERROR_STOP on
\o /dev/null

-- ad: a hub admin. ar: a hub admin who also reviews AI Training. dv: the developer (hub admin + notes_watch_all).
-- mb: a Leadership L10 member who is not an admin.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000002a1', 'quiet-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a2', 'quiet-admin-reviewer@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a3', 'quiet-dev@example.test', now()),
  ('00000000-0000-0000-0000-0000000002a4', 'quiet-member@example.test', now());
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000002a1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000002a2', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000002a2', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000002a3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000002a3', 'notes_watch_all'),
  ('00000000-0000-0000-0000-0000000002a3', 'ai_training_editor'),
  ('00000000-0000-0000-0000-0000000002a4', 'meeting_leadership');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;

-- Each person gets one unread note of every meeting kind, plus an AI Training submission.
insert into app.notifications (recipient, kind, meeting_key, item_id)
select u.id, k.kind, 'leadership', 'quiet:' || k.kind
from (values ('00000000-0000-0000-0000-0000000002a1'::uuid), ('00000000-0000-0000-0000-0000000002a2'),
             ('00000000-0000-0000-0000-0000000002a3'), ('00000000-0000-0000-0000-0000000002a4')) as u (id)
cross join (values ('mention'), ('todo_assigned'), ('rock_added'), ('rock_changed'), ('issue_added'), ('issue_solved'),
                   ('item_added'), ('item_resolved'), ('item_archived'), ('schedule_changed'), ('recap_saved'),
                   ('message')) as k (kind);
insert into app.notifications (recipient, kind, meeting_key, item_id)
select u.id, 'ai_training_submission', null, 'sunny:quiet'
from (values ('00000000-0000-0000-0000-0000000002a2'::uuid), ('00000000-0000-0000-0000-0000000002a3')) as u (id);

create function pg_temp.kinds(uid text) returns text language sql as $$
  select string_agg(kind, ',' order by kind) from l10._notifications_list_as(uid::uuid, 200, false, null)
$$;

-- 1. Hub admins: mentions and colleagues' notes only (no to-dos), in the list and the count, through the Hub's own functions.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000002a1');
select pg_temp.check((select string_agg(kind, ',' order by kind) from public.notifications_list(200, false)) = 'mention,message',
  'an admin''s list holds mentions and notes only');
select pg_temp.check(public.notifications_unread_count() = 2, 'an admin''s count holds mentions and notes only');
select pg_temp.as_user('00000000-0000-0000-0000-0000000002a2');
select pg_temp.check(public.notifications_unread_count() = 3, 'an admin who reviews AI Training keeps the homework note');
reset role;
select pg_temp.check(pg_temp.kinds('00000000-0000-0000-0000-0000000002a2') = 'ai_training_submission,mention,message', 'reviewer admin list');
-- The partner API (Ask Sunny / Ask Bubbles) reads the same rule.
select pg_temp.check(l10._notifications_unread_count_as('00000000-0000-0000-0000-0000000002a1'::uuid, array['leadership']) = 2,
  'the partner count holds mentions and notes only');

-- 2. The developer (notes_watch_all) and a member who is not an admin: unchanged.
select pg_temp.check(l10._notifications_unread_count_as('00000000-0000-0000-0000-0000000002a3'::uuid, null) = 13,
  'the developer keeps every note');
select pg_temp.check(l10._notifications_unread_count_as('00000000-0000-0000-0000-0000000002a4'::uuid, null) = 12,
  'a member keeps every meeting note');

-- 3. Nothing is deleted: losing hub_admin (or gaining notes_watch_all) brings the notes back.
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000002a1', 'notes_watch_all');
select pg_temp.check(l10._notifications_unread_count_as('00000000-0000-0000-0000-0000000002a1'::uuid, null) = 12,
  'the rows were kept');
select pg_temp.check(not app.quiet_bell(null), 'nobody signed in is not a quiet bell');
