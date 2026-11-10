-- Notes (public.send_note) tests. SYNTHETIC data only. Run after local_supabase_stub.sql and every notification
-- migration plus 20261129120000_assistant_notes (supabase/tests/run_l10_notifications_tests.sh). Every check raises.
\set ON_ERROR_STOP on
\o /dev/null

-- s1 leadership member (sends), s2 leadership member, s3 leadership member with notes switched off,
-- s4 hub_admin, s5 maintenance only, s6 no meeting role.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 's2@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 's3@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 's4@example.test'),
  ('00000000-0000-0000-0000-0000000000c5', 's5@example.test'),
  ('00000000-0000-0000-0000-0000000000c6', 's6@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c4', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c5', 'meeting_maintenance');
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Sender One'),
  ('00000000-0000-0000-0000-0000000000c2', 'Reader Two');
insert into app.notification_prefs (user_id, kind, enabled) values ('00000000-0000-0000-0000-0000000000c3', 'message', false);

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
-- "recipient-suffix:status" for one send, sorted.
create function pg_temp.send(meeting text, ids uuid[], body text, ref text) returns text language sql as $$
  select string_agg(right(recipient::text, 2) || ':' || status, ',' order by recipient)
  from public.send_note(meeting, ids, body, ref) $$;

\set S1 '00000000-0000-0000-0000-0000000000c1'

-- 1. One send: each recipient's outcome; only real members of the meeting get the note; sender is not notified.
set role authenticated;
select pg_temp.as_user(:'S1');
do $$ declare got text; begin
  got := pg_temp.send('leadership',
    array['00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c4',
          '00000000-0000-0000-0000-0000000000c5', '00000000-0000-0000-0000-0000000000c6', '00000000-0000-0000-0000-0000000000c1',
          '00000000-0000-0000-0000-0000000000c2']::uuid[],
    'Please look at the Lawrence lease before Tuesday.', 'call_abc-1');
  if got <> 'c1:self,c2:sent,c3:muted,c4:sent,c5:not_in_meeting,c6:not_in_meeting' then raise exception 'send outcomes: %', got; end if;
end $$;
reset role;
do $$ declare r record; begin
  if (select count(*) from app.notifications) <> 2 then raise exception 'expected 2 notes, got %', (select count(*) from app.notifications); end if;
  select * into r from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c2';
  if r.kind <> 'message' or r.meeting_key <> 'leadership' or r.actor_id <> '00000000-0000-0000-0000-0000000000c1'
     or r.actor_name <> 'Sender One' or r.excerpt <> 'Please look at the Lawrence lease before Tuesday.'
     or r.item_id <> 'note:00000000-0000-0000-0000-0000000000c1:call_abc-1' then
    raise exception 'note row wrong: %', row_to_json(r);
  end if;
end $$;

-- 2. The recipient sees it through the normal list; pressing Send again (same ref) never sends a second copy,
--    even after the recipient has read it.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
do $$ begin
  if (select count(*) from public.notifications_list(50, false) where kind = 'message' and actor_name = 'Sender One') <> 1 then
    raise exception 'recipient cannot see the note';
  end if;
  perform public.notifications_mark_all_read();
end $$;
select pg_temp.as_user(:'S1');
do $$ declare got text; begin
  got := pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'Please look at the Lawrence lease before Tuesday.', 'call_abc-1');
  if got <> 'c2:already_sent' then raise exception 'resend should be already_sent: %', got; end if;
  -- A new draft (new ref) is a new note.
  got := pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'Second note', 'call_abc-2');
  if got <> 'c2:sent' then raise exception 'new ref should send: %', got; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c2') <> 2 then raise exception 'expected 2 notes for c2'; end if;
end $$;

-- 3. Plain text, up to 500 characters (other kinds stay at 140).
set role authenticated;
select pg_temp.as_user(:'S1');
do $$ declare e text; begin
  perform pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c4']::uuid[],
    E'<b>Bold</b>\tline\nnext   line ' || repeat('x', 400), 'call_long');
  select excerpt into e from app.notifications where item_id like '%:call_long';
  if e like '%<%' or e like '%>%' or e like E'%\n%' or e like E'%\t%' then raise exception 'markup or control chars kept: %', e; end if;
  if e not like 'bBold/b line next line x%' then raise exception 'text not cleaned as expected: %', left(e, 40); end if;
  if length(e) <= 140 then raise exception 'long note was cut to 140'; end if;
end $$;
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], repeat('y', 501), 'call_x')$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], '   ', 'call_x')$$, '22023');
reset role;
-- The table itself still refuses a long excerpt on any other kind.
select pg_temp.expect_error($$insert into app.notifications (recipient, kind, meeting_key, excerpt) values ('00000000-0000-0000-0000-0000000000c2', 'mention', 'leadership', repeat('z', 141))$$, '23514');

-- 4. Bad input and access.
set role authenticated;
select pg_temp.as_user(:'S1');
select pg_temp.expect_error($$select pg_temp.send('nope', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', 'r1')$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', array[]::uuid[], 'hi', 'r1')$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', array[null]::uuid[], 'hi', 'r1')$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', 'bad ref!')$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', repeat('r', 61))$$, '22023');
select pg_temp.expect_error($$select pg_temp.send('leadership', (select array_agg(gen_random_uuid()) from generate_series(1, 11)), 'hi', 'r1')$$, '22023');
-- The sender cannot open Maintenance: refused.
select pg_temp.expect_error($$select pg_temp.send('maintenance', array['00000000-0000-0000-0000-0000000000c5']::uuid[], 'hi', 'r1')$$, '42501');
-- Someone with no meeting role cannot send at all.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c6');
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', 'r1')$$, '42501');
-- Not signed in.
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', 'r1')$$, '42501');
reset role;
-- anon may not call it at all.
set role anon;
select pg_temp.expect_error($$select public.send_note('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'hi', 'r1')$$, '42501');
reset role;
-- Nobody can insert notes directly through the API.
set role authenticated;
select pg_temp.as_user(:'S1');
select pg_temp.expect_error($$insert into app.notifications (recipient, kind, meeting_key, excerpt) values ('00000000-0000-0000-0000-0000000000c2', 'message', 'leadership', 'x')$$, '42501');
reset role;

-- 5. Hourly limit: 30 notes per sender per hour.
create function pg_temp.sent_count() returns integer language sql as $$
  select count(*)::integer from app.notifications where kind = 'message' and actor_id = '00000000-0000-0000-0000-0000000000c1' $$;
do $$ declare n integer := pg_temp.sent_count(); i integer; begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c1', 'role', 'authenticated')::text, false);
  for i in 1..(30 - n) loop
    perform public.send_note('leadership', array['00000000-0000-0000-0000-0000000000c4']::uuid[], 'bulk ' || i, 'bulk_' || i);
  end loop;
  if pg_temp.sent_count() <> 30 then raise exception 'expected 30 sent, got %', pg_temp.sent_count(); end if;
end $$;
set role authenticated;
select pg_temp.as_user(:'S1');
select pg_temp.expect_error($$select pg_temp.send('leadership', array['00000000-0000-0000-0000-0000000000c2']::uuid[], 'one too many', 'r_over')$$, '54000');
reset role;

-- 6. Preferences: 'message' is a switchable kind, on by default.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
do $$ begin
  if (public.notification_prefs_get() ->> 'message')::boolean is not true then raise exception 'message should default on'; end if;
  perform public.notification_prefs_set('message', false);
  if (public.notification_prefs_get() ->> 'message')::boolean is not false then raise exception 'message pref did not save'; end if;
end $$;
reset role;

\o
select 'assistant notes tests passed';
