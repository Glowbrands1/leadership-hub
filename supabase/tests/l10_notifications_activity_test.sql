-- Meeting activity notes for every attendee (20261209120000_notifications_meeting_activity). SYNTHETIC data only.
-- Paulyne, 23 Nov 2026: "can we get notifications for all people attendees when someone resolve or add or archived
-- something in the meeting they are attendees in". Run after local_supabase_stub.sql and every migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- a1 saves (leadership attendee), a2 and a3 attendees, a4 attendee who switches "added" off, a5 hub_admin (opens
-- every meeting but attends none), a6 attends another meeting.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'a1@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'a2@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'a3@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'a4@example.test'),
  ('00000000-0000-0000-0000-0000000000c5', 'a5@example.test'),
  ('00000000-0000-0000-0000-0000000000c6', 'a6@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c4', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c5', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c6', 'meeting_maintenance');
insert into app.person_names (user_id, name) values ('00000000-0000-0000-0000-0000000000c2', 'Ada Sample');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
end $$;
create function pg_temp.notes(uid text) returns text language sql as $$
  select coalesce(string_agg(kind || '|' || item_id || '|' || count, ';' order by kind, item_id), '')
  from app.notifications where recipient = uid::uuid $$;
create function pg_temp.clear() returns void language sql as $$ delete from app.notifications $$;
-- Saves as a1 on top of the current version.
create function pg_temp.save(doc text) returns void language plpgsql as $$
declare v integer;
begin
  select coalesce(max(version), 0) into v from l10.meeting_state where meeting_key = 'leadership';
  perform set_config('role', 'authenticated', true);
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  perform public.l10_save_meeting('leadership', v, doc::jsonb);
  perform set_config('role', 'postgres', true);
end $$;
create function pg_temp.expect(uid text, want text, label text) returns void language plpgsql as $$
begin
  if pg_temp.notes(uid) <> want then raise exception '%: expected "%" but got "%"', label, want, pg_temp.notes(uid); end if;
end $$;

\set A1 '00000000-0000-0000-0000-0000000000c1'
\set A2 '00000000-0000-0000-0000-0000000000c2'
\set A3 '00000000-0000-0000-0000-0000000000c3'
\set A4 '00000000-0000-0000-0000-0000000000c4'

-- 0. The defaults: all on. a4 switches "a to-do, rock or headline is added" off.
set role authenticated;
select pg_temp.as_user(:'A4');
do $$ declare p jsonb := public.notification_prefs_get(); begin
  if not (p->>'issue_added')::boolean then raise exception 'issue_added should now default on: %', p; end if;
  if not (p->>'item_added')::boolean or not (p->>'item_resolved')::boolean or not (p->>'item_archived')::boolean then
    raise exception 'activity kinds should default on: %', p; end if;
  perform public.notification_prefs_set('item_added', false);
  if (public.notification_prefs_get()->>'item_added')::boolean then raise exception 'item_added switch did not save'; end if;
end $$;
reset role;

-- 1. An issue is added, then solved: every other attendee and (since 20261223120000) the admin who attends nothing;
-- never the actor or another meeting's attendee.
select pg_temp.save('{"issues":[{"id":"i1","title":"Roof leak","notes":"","resolved":false}]}');
select pg_temp.save('{"issues":[{"id":"i1","title":"Roof leak","notes":"","resolved":true}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c2', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'a2 issue');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'a3 issue');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c4', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'a4 issue');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c1', '', 'actor');
  -- Changed on purpose by 20261223120000_l10_admins_hear_every_meeting (the owner, 28 Nov 2026: "i still need to get
  -- notified even if im not"): a hub admin hears every meeting's activity. It was '' here before.
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c5', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'admin who attends nothing');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c6', '', 'other meeting');
end $$;

-- 2. A to-do is added for Ada (a2): Ada gets "gave you a to-do" only, not a second "added" note; a3 gets "added";
-- a4 switched "added" off. Then it is ticked done: everyone gets "resolved".
select pg_temp.clear();
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":false}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c2', 'todo_assigned|todos:t1|1', 'owner: one note');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', 'item_added|todos:t1|1', 'a3 to-do added');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c4', '', 'a4 switched added off');
  if (select excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c3') <> 'To-do: Call the landlord' then
    raise exception 'to-do excerpt: %', (select excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c3'); end if;
end $$;
select pg_temp.clear();
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":true}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c2', 'item_resolved|todos:t1|1', 'a2 to-do done');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', 'item_resolved|todos:t1|1', 'a3 to-do done');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c4', 'item_resolved|todos:t1|1', 'a4 to-do done');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c1', '', 'actor');
end $$;

-- 3. A rock is added (owner with no account), marked done, archived. Restoring it, un-ticking a to-do and a save
-- that changes nothing send nothing.
select pg_temp.clear();
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":true}],"rocks":[{"id":"r1","title":"Open the new store","owner":"Nobody Known","status":"on-track","milestones":[]}]}');
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":true}],"rocks":[{"id":"r1","title":"Open the new store","owner":"Nobody Known","status":"done","milestones":[]}]}');
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":true}],"rocks":[{"id":"r1","title":"Open the new store","owner":"Nobody Known","status":"done","milestones":[],"archived":true}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', 'item_added|rocks:r1|1;item_archived|rocks:r1|1;item_resolved|rocks:r1|1', 'a3 rock');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c4', 'item_archived|rocks:r1|1;item_resolved|rocks:r1|1', 'a4 rock');
  if (select excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c3' and kind = 'item_archived') <> 'Rock: Open the new store' then
    raise exception 'rock excerpt'; end if;
end $$;
select pg_temp.clear();
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":false}],"rocks":[{"id":"r1","title":"Open the new store","owner":"Nobody Known","status":"done","milestones":[],"archived":false}]}');
select pg_temp.save('{"todos":[{"id":"t1","text":"Call the landlord","owner":"Ada Sample","done":false}],"rocks":[{"id":"r1","title":"Open the new store","owner":"Nobody Known","status":"done","milestones":[],"archived":false}]}');
do $$ begin
  if (select count(*) from app.notifications where kind in ('item_added','item_resolved','item_archived','issue_added','issue_solved')) <> 0 then
    raise exception 'restore / un-tick / identical save sent activity: %', pg_temp.notes('00000000-0000-0000-0000-0000000000c3'); end if;
end $$;

-- 4. A headline is added. A rock added already archived, or a to-do added already done, is not "added".
select pg_temp.clear();
select pg_temp.save('{"headlines":[{"id":"h1","kind":"customer","text":"Five-star review","author":"A1"}],"todos":[{"id":"t2","text":"x","owner":"","done":true}],"rocks":[{"id":"r2","title":"old","owner":"","status":"on-track","milestones":[],"archived":true}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', 'item_added|headlines:h1|1', 'a3 headline only');
  if (select excerpt from app.notifications where recipient = '00000000-0000-0000-0000-0000000000c3') <> 'Headline: Five-star review' then
    raise exception 'headline excerpt'; end if;
end $$;

-- 5. A person who switched issue_added off keeps it off.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'A3');
select public.notification_prefs_set('issue_added', false);
reset role;
select pg_temp.save('{"issues":[{"id":"i2","title":"Late deliveries","notes":"","resolved":false}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c3', '', 'a3 switched issue_added off');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000c2', 'issue_added|issues:i2|1', 'a2 still gets it');
end $$;

\o
select 'notification activity tests passed';
