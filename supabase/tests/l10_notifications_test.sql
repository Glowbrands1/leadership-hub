-- Notification tests. SYNTHETIC data only. Run after local_supabase_stub.sql and every migration
-- (supabase/tests/run_l10_notifications_tests.sh). Every check raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

-- Actors: n1 leadership member (saves), n2 leadership member, n3 leadership member with prefs off,
-- n4 hub_admin (not a member), n5 maintenance only, n6 has no meeting role.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'n1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'n2@example.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'n3@example.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'n4@example.test'),
  ('00000000-0000-0000-0000-0000000000b5', 'n5@example.test'),
  ('00000000-0000-0000-0000-0000000000b6', 'n6@example.test');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000b3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000b4', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000b5', 'meeting_maintenance');
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000b2', 'Test Two'),
  ('00000000-0000-0000-0000-0000000000b2', 'Twoey'),
  ('00000000-0000-0000-0000-0000000000b5', 'Test Five');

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
-- Superuser view of one person's notes: "kind|item|count" sorted.
create function pg_temp.notes(uid text) returns text language sql as $$
  select coalesce(string_agg(kind || '|' || item_id || '|' || count, ';' order by kind, item_id), '')
  from app.notifications where recipient = uid::uuid $$;
create function pg_temp.clear() returns void language sql as $$ delete from app.notifications $$;
-- Whether 20261223120000_l10_admins_hear_every_meeting is applied (hub admins hear every meeting's activity and recaps).
-- The runners written before it stop earlier; run_l10_partner_tests.sh applies it.
create function pg_temp.admins_hear() returns boolean language sql as $$
  select pg_get_functiondef('l10.record_recap(text, uuid, numeric, integer, uuid)'::regprocedure) like '%hub_admin%' $$;

\set U1 '00000000-0000-0000-0000-0000000000b1'
\set U2 '00000000-0000-0000-0000-0000000000b2'
\set U3 '00000000-0000-0000-0000-0000000000b3'
\set U4 '00000000-0000-0000-0000-0000000000b4'
\set U5 '00000000-0000-0000-0000-0000000000b5'
\set U6 '00000000-0000-0000-0000-0000000000b6'

-- 1. Mention only when a NEW @-token is added; typed names never notify; no self-notification; re-save repeats nothing.
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 0, '{"issues":[{"id":"i1","title":"Hiring","notes":"plain"}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> '' then raise exception 'save without token notified: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
end $$;
set role authenticated;
select pg_temp.as_user(:'U1');
-- typed name and half-typed token: nothing.
select public.l10_save_meeting('leadership', 1,
  '{"issues":[{"id":"i1","title":"Hiring","notes":"ask Test Two and @Twoey and @[Test Two|00000000-0000-0000-0000-0000000000b2"}]}');
reset role;
do $$ begin
  if (select count(*) from app.notifications) <> 0 then raise exception 'typed names or partial token notified'; end if;
end $$;
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 2,
  '{"issues":[{"id":"i1","title":"Hiring","notes":"ask @[Test Two|00000000-0000-0000-0000-0000000000b2] and myself @[Me|00000000-0000-0000-0000-0000000000b1] and outsider @[Out|00000000-0000-0000-0000-0000000000b5] and none @[X|00000000-0000-0000-0000-0000000000b6]"}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'mention|issues:i1|1' then raise exception 'n2 should have one mention: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b1') <> '' then raise exception 'self-notification'; end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b5') <> '' then raise exception 'person without access to this meeting was notified'; end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b6') <> '' then raise exception 'person with no role was notified'; end if;
  if (select excerpt from app.notifications limit 1) like '%|%' or (select excerpt from app.notifications limit 1) not like '%@%' then
    raise exception 'excerpt should show @name, not the raw token: %', (select excerpt from app.notifications limit 1);
  end if;
end $$;
-- Re-saving unchanged text repeats nothing (count stays 1).
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 3,
  '{"issues":[{"id":"i1","title":"Hiring","notes":"ask @[Test Two|00000000-0000-0000-0000-0000000000b2] and myself @[Me|00000000-0000-0000-0000-0000000000b1] and outsider @[Out|00000000-0000-0000-0000-0000000000b5] and none @[X|00000000-0000-0000-0000-0000000000b6]","rank":1}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'mention|issues:i1|1' then raise exception 're-save repeated the mention: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
end $$;

-- 1b. A forged display name inside the token is never shown; the account's own name is. Plain text only, <= 140.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 4, jsonb_build_object('issues', jsonb_build_array(jsonb_build_object(
  'id','i2','title','Hiring','notes',
  'hey @[The CEO says wire money|00000000-0000-0000-0000-0000000000b2] <script>alert(1)</script> ' || repeat('long ', 80)))));
reset role;
do $$ declare e text; begin
  select excerpt into e from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b2';
  if e is null then raise exception 'second token in a changed text should notify'; end if;
  if e like '%CEO%' then raise exception 'forged token name leaked: %', e; end if;
  if e like '%<%' or e like '%>%' then raise exception 'markup in excerpt: %', e; end if;
  if length(e) > 140 then raise exception 'excerpt too long: %', length(e); end if;
  if e not like 'hey @Test Two%' then raise exception 'excerpt should show the trusted name: %', e; end if;
end $$;

-- 2. Unread same-kind-same-item notes update in place; after reading, a fresh note follows.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 5, '{"issues":[{"id":"i9","title":"x","notes":"a"}]}');
select public.l10_save_meeting('leadership', 6, '{"issues":[{"id":"i9","title":"x","notes":"a @[T|00000000-0000-0000-0000-0000000000b2]"}]}');
select public.l10_save_meeting('leadership', 7, '{"issues":[{"id":"i9","title":"x","notes":"a @[T|00000000-0000-0000-0000-0000000000b3]"}]}');
select public.l10_save_meeting('leadership', 8, '{"issues":[{"id":"i9","title":"x","notes":"a @[T|00000000-0000-0000-0000-0000000000b2] again"}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'mention|issues:i9|2' then raise exception 'unread note should fold to count 2: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b3') <> 'mention|issues:i9|1' then raise exception 'n3 note: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b3'); end if;
end $$;
set role authenticated;
select pg_temp.as_user(:'U2');
do $$ begin
  if public.notifications_unread_count() <> 1 then raise exception 'unread count should be 1'; end if;
  if public.notifications_mark_all_read() <> 1 then raise exception 'mark all read'; end if;
  if public.notifications_unread_count() <> 0 then raise exception 'unread should be 0'; end if;
end $$;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 9, '{"issues":[{"id":"i9","title":"x","notes":"a @[T|00000000-0000-0000-0000-0000000000b2] again and more"}]}');
reset role;
do $$ begin
  -- the old tokens are not new, so no new note; add a brand-new person token for a fresh note elsewhere
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b2') <> 1 then raise exception 'unchanged token must not renotify'; end if;
end $$;

-- 3. A stale save makes none.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 3, '{"issues":[{"id":"zz","title":"t","notes":"@[T|00000000-0000-0000-0000-0000000000b2]"}]}')$$, 'L1001');
reset role;
do $$ begin
  if (select count(*) from app.notifications) <> 0 then raise exception 'stale save wrote notes'; end if;
end $$;

-- 4. A refused save (no role) makes none and keeps 42501.
set role authenticated;
select pg_temp.as_user(:'U6');
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 10, '{"issues":[{"id":"zz","title":"t","notes":"@[T|00000000-0000-0000-0000-0000000000b2]"}]}')$$, '42501');
reset role;
do $$ begin if (select count(*) from app.notifications) <> 0 then raise exception 'refused save wrote notes'; end if; end $$;

-- 5. To-dos: assigned through the name mapping (any mapped alias), not to self, not for done to-dos, not for unmapped names.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 10, '{"todos":[
  {"id":"t1","text":"call the vendor","owner":"Twoey","done":false},
  {"id":"t2","text":"nobody mapped","owner":"Unmapped Person","done":false},
  {"id":"t3","text":"finished already","owner":"Test Two","done":true}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'todo_assigned|todos:t1|1' then raise exception 'todo notes: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if (select count(*) from app.notifications) <> 1 then raise exception 'only one todo note expected'; end if;
end $$;
-- the same owner again changes nothing; a reassignment notifies the new owner (n5 has no access to this meeting: nothing).
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 11, '{"todos":[
  {"id":"t1","text":"call the vendor today","owner":"Test Two","done":false},
  {"id":"t2","text":"nobody mapped","owner":"Test Five","done":false}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'todo_assigned|todos:t1|1' then raise exception 'same owner (alias) re-notified: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b5') <> '' then raise exception 'person without access to the meeting got a to-do note'; end if;
end $$;

-- 6. Rocks: added, status change, milestone change; all to the owner only.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 12, '{"rocks":[{"id":"r1","title":"Open Q4","owner":"Test Two","status":"on-track","milestones":[{"id":"m1","text":"a","done":false}]}]}');
select public.l10_save_meeting('leadership', 13, '{"rocks":[{"id":"r1","title":"Open Q4","owner":"Test Two","status":"off-track","milestones":[{"id":"m1","text":"a","done":false}]}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'rock_added|rocks:r1|1;rock_changed|rocks:r1|1' then raise exception 'rock notes: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
end $$;
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 14, '{"rocks":[{"id":"r1","title":"Open Q4","owner":"Test Two","status":"off-track","milestones":[{"id":"m1","text":"a","done":true}]}]}');
select public.l10_save_meeting('leadership', 15, '{"rocks":[{"id":"r1","title":"Open Q4 renamed","owner":"Test Two","status":"off-track","milestones":[{"id":"m1","text":"a","done":true}]}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'rock_added|rocks:r1|1;rock_changed|rocks:r1|2' then raise exception 'milestone change should fold, rename should not notify: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
end $$;

-- 7. Issues: added is OFF by default; solved is on. Members, and since 20261223120000 every hub admin (n4, no member);
--    not the actor.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 16, '{"issues":[{"id":"s1","title":"Roof leak","notes":"","resolved":false}]}');
select public.l10_save_meeting('leadership', 17, '{"issues":[{"id":"s1","title":"Roof leak","notes":"","resolved":true}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'issue_solved|issues:s1|1' then raise exception 'n2: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b3') <> 'issue_solved|issues:s1|1' then raise exception 'n3: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b3'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b1') <> '' then raise exception 'actor notified of own change'; end if;
  -- Changed on purpose by 20261223120000_l10_admins_hear_every_meeting (the owner, 28 Nov 2026: "i still need to get
  -- notified even if im not"): with it a hub admin who is no member hears what members hear; without it (the older
  -- runners stop before it), nothing.
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b4') <> (case when pg_temp.admins_hear() then 'issue_solved|issues:s1|1' else '' end) then
    raise exception 'non-member admin: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b4'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b5') <> '' then raise exception 'other meeting member notified'; end if;
end $$;
-- Turning issue_added ON (through the API function) makes new issues notify that person only.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U2');
do $$ begin
  if (public.notification_prefs_get()->>'issue_added')::boolean then raise exception 'issue_added should default off'; end if;
  if not (public.notification_prefs_get()->>'mention')::boolean then raise exception 'mention should default on'; end if;
  perform public.notification_prefs_set('issue_added', true);
  perform public.notification_prefs_set('issue_solved', false);
end $$;
select pg_temp.expect_error($$select public.notification_prefs_set('bogus', true)$$, '22023');
select pg_temp.expect_error($$select public.notification_prefs_set('more', true)$$, '22023');
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 18, '{"issues":[{"id":"s1","title":"Roof leak","notes":"","resolved":true},{"id":"s2","title":"New one","notes":""}]}');
select public.l10_save_meeting('leadership', 19, '{"issues":[{"id":"s1","title":"Roof leak","notes":"","resolved":false},{"id":"s2","title":"New one","notes":"","resolved":true}]}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') <> 'issue_added|issues:s2|1' then raise exception 'n2 prefs: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b3') <> 'issue_solved|issues:s2|1' then raise exception 'n3 defaults: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b3'); end if;
end $$;

-- 8. Cascade message mention.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 20, '{"cascade":"tell @[T|00000000-0000-0000-0000-0000000000b3] please"}');
reset role;
do $$ begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b3') <> 'mention|cascade|1' then raise exception 'cascade: %', pg_temp.notes('00000000-0000-0000-0000-0000000000b3'); end if;
end $$;

-- 9. Recap note: members and hub admins (20261223120000) except the actor, once per session; a repeated call makes no
--    second note.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_end_meeting('leadership', 'S1', 'c', 8, 60, '[{"name":"a"},{"name":"b"}]', '[]', '[]');
select public.l10_end_meeting('leadership', 'S1', 'c', 8, 60, '[{"name":"a"},{"name":"b"}]', '[]', '[]');
reset role;
do $$ begin
  -- 3, not 2, with 20261223120000: the hub admin n4 is told too (on purpose; the owner, 28 Nov 2026).
  if (select count(*) from app.notifications where kind = 'recap_saved') <> (case when pg_temp.admins_hear() then 3 else 2 end) then
    raise exception 'recap should notify the 2 other members (and a hub admin) once, got %', (select count(*) from app.notifications); end if;
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b1') <> '' then raise exception 'actor got recap note'; end if;
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b4' and kind = 'recap_saved')
     <> (case when pg_temp.admins_hear() then 1 else 0 end) then
    raise exception 'non-member admin: recap note %', pg_temp.notes('00000000-0000-0000-0000-0000000000b4'); end if;
end $$;

-- 10. Someone who lost the meeting role sees nothing of it (list, count, table), and gets it back with the role.
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 21, '{"cascade":"reset"}');
select public.l10_save_meeting('leadership', 22, '{"cascade":"hi @[T|00000000-0000-0000-0000-0000000000b3]"}');
select pg_temp.as_user(:'U3');
do $$ begin
  if public.notifications_unread_count() <> 1 then raise exception 'n3 should see 1'; end if;
  if (select count(*) from public.notifications_list()) <> 1 then raise exception 'list should show 1'; end if;
  if (select count(*) from app.notifications) <> 1 then raise exception 'table select should show 1'; end if;
end $$;
reset role;
update app.user_roles set expires_at = now() - interval '1 minute' where user_id = '00000000-0000-0000-0000-0000000000b3';
set role authenticated;
select pg_temp.as_user(:'U3');
do $$ begin
  if public.notifications_unread_count() <> 0 then raise exception 'lost role: count must be 0'; end if;
  if (select count(*) from public.notifications_list()) <> 0 then raise exception 'lost role: list must be empty'; end if;
  if (select count(*) from app.notifications) <> 0 then raise exception 'lost role: table must be empty'; end if;
end $$;
reset role;
update app.user_roles set expires_at = null where user_id = '00000000-0000-0000-0000-0000000000b3';

-- 11. Row security: no reading, updating (except read_at), inserting or deleting another person's rows.
insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt) values ('00000000-0000-0000-0000-0000000000b2', 'mention', 'leadership', 'rls', 'x');
set role authenticated;
select pg_temp.as_user(:'U2');
do $$ declare c int; begin
  if (select count(*) from app.notifications where recipient <> auth.uid()) <> 0 then raise exception 'n2 reads others'' notes'; end if;
  update app.notifications set read_at = now() where recipient = '00000000-0000-0000-0000-0000000000b3'; get diagnostics c = row_count;
  if c <> 0 then raise exception 'n2 updated another''s note'; end if;
end $$;
select pg_temp.expect_error($$update app.notifications set excerpt = 'x' where recipient = auth.uid()$$, '42501');
select pg_temp.expect_error($$update app.notifications set recipient = '00000000-0000-0000-0000-0000000000b3'$$, '42501');
select pg_temp.expect_error($$insert into app.notifications (recipient, kind, meeting_key) values (auth.uid(), 'mention', 'leadership')$$, '42501');
select pg_temp.expect_error($$insert into app.notifications (recipient, kind, meeting_key) values ('00000000-0000-0000-0000-0000000000b3', 'mention', 'leadership')$$, '42501');
select pg_temp.expect_error($$delete from app.notifications$$, '42501');
select pg_temp.expect_error($$select * from app.person_names$$, '42501');
do $$ declare c int; begin
  update app.notifications set read_at = now() where recipient = auth.uid(); get diagnostics c = row_count;
  if c < 1 then raise exception 'read_at must stay updatable for own rows'; end if;
end $$;
-- preferences: own rows only, no direct writes.
select pg_temp.expect_error($$insert into app.notification_prefs values (auth.uid(), 'mention', false)$$, '42501');
do $$ begin if (select count(*) from app.notification_prefs where user_id <> auth.uid()) <> 0 then raise exception 'prefs of others visible'; end if; end $$;
-- The recorder and its helpers are not callable through the API.
select pg_temp.expect_error($$select l10.record_changes('leadership','{}','{}', auth.uid())$$, '42501');
select pg_temp.expect_error($$select l10.notif_emit(auth.uid(),'mention','leadership','x','x',null,null)$$, '42501');
select pg_temp.expect_error($$select l10.record_recap('leadership', gen_random_uuid(), 1, 1, auth.uid())$$, '42501');
-- anon gets nothing.
reset role;
set role anon;
select pg_temp.expect_error($$select public.notifications_list()$$, '42501');
select pg_temp.expect_error($$select * from app.notifications$$, '42501');
reset role;
-- mark_read ignores other people's ids.
set role authenticated;
select pg_temp.as_user(:'U1');
do $$ declare other uuid; begin
  select id into other from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b3' limit 1;
  if public.notifications_mark_read(array[other]) <> 0 then raise exception 'marked another person''s note'; end if;
end $$;
reset role;

-- 12. Caps (n2 turned issue_added on in step 7, so each new issue gives n2 two notes: a mention and an added note): at most 20 new notes from one save; 100 per person per hour, the rest fold into "and N more".
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 23, jsonb_build_object('issues', (
  select jsonb_agg(jsonb_build_object('id','c'||g,'title','t','notes','@[T|00000000-0000-0000-0000-0000000000b2]')) from generate_series(1,60) g)));
reset role;
do $$ begin
  if (select count(*) from app.notifications) <> 20 then raise exception 'per-save cap: expected 20, got %', (select count(*) from app.notifications); end if;
end $$;
select pg_temp.clear();
insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt)
  select '00000000-0000-0000-0000-0000000000b2', 'mention', 'leadership', 'old' || g, 'x' from generate_series(1,100) g;
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('leadership', 24, jsonb_build_object('issues', (
  select jsonb_agg(jsonb_build_object('id','h'||g,'title','t','notes','@[T|00000000-0000-0000-0000-0000000000b2]')) from generate_series(1,3) g)));
reset role;
do $$ begin
  if (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b2') <> 101 then raise exception 'hourly cap: expected 100 + 1 fold note, got %', (select count(*) from app.notifications where recipient = '00000000-0000-0000-0000-0000000000b2'); end if;
  if (select excerpt from app.notifications where kind = 'more') <> 'and 6 more' then raise exception 'fold note: %', (select excerpt from app.notifications where kind = 'more'); end if;
end $$;

-- 13. The recorder can NEVER fail a save: force an error inside it and the save still succeeds.
select pg_temp.clear();
create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'simulated recorder failure' using errcode = 'XX000'; end $$;
reset role;
create function public.zz_boom() returns trigger language plpgsql as $$ begin raise exception 'simulated recorder failure' using errcode = 'XX000'; end $$;
create trigger zz_boom before insert on app.notifications for each row execute function public.zz_boom();
set role authenticated;
select pg_temp.as_user(:'U1');
do $$ declare r jsonb; begin
  r := public.l10_save_meeting('leadership', 25, '{"cascade":"x @[T|00000000-0000-0000-0000-0000000000b2]","marker":"saved"}');
  if (r->>'version')::int <> 26 then raise exception 'save must succeed even when the recorder fails: %', r; end if;
  if public.l10_load_meeting('leadership')->'data'->>'marker' <> 'saved' then raise exception 'document not saved'; end if;
  r := public.l10_end_meeting('leadership', 'S-boom', 'c', 8, 60, '[]', '[]', '[]');
  if not (r->>'created')::boolean then raise exception 'end meeting must succeed even when the recorder fails'; end if;
end $$;
reset role;
drop trigger zz_boom on app.notifications;
do $$ begin if (select count(*) from app.notifications) <> 0 then raise exception 'failed recorder left partial notes'; end if; end $$;

-- 14. Existing behaviour kept: 1 MB limit, shape check, unknown meeting, stale (L1001) still raise the same codes.
set role authenticated;
select pg_temp.as_user(:'U1');
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 26, jsonb_build_object('x', repeat('a', 1100000)))$$, '22023');
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 26, '[1]'::jsonb)$$, '22023');
select pg_temp.expect_error($$select public.l10_save_meeting('nope', 0, '{}'::jsonb)$$, '22023');
select pg_temp.expect_error($$select public.l10_save_meeting('maintenance', 0, '{}'::jsonb)$$, '42501');
select pg_temp.expect_error($$select public.l10_save_meeting('leadership', 3, '{}'::jsonb)$$, 'L1001');
-- A document of odd shapes (non-object list items, missing ids, non-string text) never breaks a save.
select public.l10_save_meeting('leadership', 26, '{"issues":[1,"a",{"title":"no id"},{"id":5,"notes":7}],"todos":"nope","rocks":[{"id":"q","milestones":"x","owner":null}]}');
reset role;

-- 15. Retention: read notes older than 90 days are hidden from the list and removable by the purge (service only).
select pg_temp.clear();
insert into app.notifications (recipient, kind, meeting_key, item_id, excerpt, read_at) values
  ('00000000-0000-0000-0000-0000000000b2', 'mention', 'leadership', 'old', 'x', now() - interval '91 days'),
  ('00000000-0000-0000-0000-0000000000b2', 'mention', 'leadership', 'new', 'x', now() - interval '10 days');
set role authenticated;
select pg_temp.as_user(:'U2');
do $$ begin if (select count(*) from public.notifications_list()) <> 1 then raise exception 'old read note should be hidden'; end if; end $$;
select pg_temp.expect_error($$select app.purge_old_notifications()$$, '42501');
reset role;
do $$ begin
  if app.purge_old_notifications() <> 1 then raise exception 'purge should remove 1'; end if;
  if (select count(*) from app.notifications) <> 1 then raise exception 'purge removed too much'; end if;
end $$;

-- 16. Cost of the diff (synthetic): a document the size of the real Leadership one (~105 issues with notes, 16 rocks
-- with 63 milestones, 27 scorecard weeks, ~42 KB) saved through the real save path, and a worst case of 2000
-- items per list with EVERY item changed (calls the recorder directly: that document is over the 1 MB save limit).
select pg_temp.clear();
create function pg_temp.real_size_doc(changed boolean) returns jsonb language sql as $$
  select jsonb_build_object(
    'scorecard', (select jsonb_agg(jsonb_build_object('id','sc'||g,'metric','Metric '||g,'owner','Test Two','goal','>= 7%','goalValue',7,
                    'higherIsBetter',true,'format','percent','weeks',(select jsonb_agg(round((random()*10)::numeric,2)) from generate_series(1,27)))) from generate_series(1,20) g),
    'weekEndings', (select jsonb_agg('01/'||lpad(g::text,2,'0')||'/2026') from generate_series(1,27) g),
    'issues', (select jsonb_agg(jsonb_build_object('id','i'||g,'title','Issue title number '||g,
                 'notes', repeat('Synthetic note text for the benchmark. ', 4)
                          || case when changed and g = 3 then ' @[T|00000000-0000-0000-0000-0000000000b2]' else '' end,
                 'resolved', changed and g = 4)) from generate_series(1,105) g)
               || case when changed then jsonb_build_array(jsonb_build_object('id','inew','title','New','notes','')) else '[]'::jsonb end,
    'rocks', (select jsonb_agg(jsonb_build_object('id','r'||g,'title','Rock '||g,'owner','Test Two',
                 'status', case when changed and g = 1 then 'off-track' else 'on-track' end,
                 'milestones', (select jsonb_agg(jsonb_build_object('id','r'||g||'m'||m,'text','Milestone '||m,'done',false))
                                from generate_series(1, case when g <= 15 then 4 else 3 end) m))) from generate_series(1,16) g),
    'todos', (select jsonb_agg(jsonb_build_object('id','t'||g,'text','Todo '||g,'owner','Test Two','done',false)) from generate_series(1,30) g),
    'headlines', '[]'::jsonb, 'cascade', 'weekly message');
$$;
select pg_temp.clear();
reset role;
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b2', 'meeting_bcs_dm'), ('00000000-0000-0000-0000-0000000000b3', 'meeting_bcs_dm');
-- baseline version (not timed), then the timed realistic save
delete from app.notifications;
insert into l10.meeting_state (meeting_key, data, version) values ('bcs-dm', pg_temp.real_size_doc(false), 1);
set role authenticated;
select pg_temp.as_user(:'U4');
do $$ declare t0 timestamptz; ms numeric; sz int; begin
  sz := octet_length(pg_temp.real_size_doc(false)::text);
  t0 := clock_timestamp();
  perform public.l10_save_meeting('bcs-dm', 1, pg_temp.real_size_doc(true));
  ms := extract(milliseconds from clock_timestamp() - t0);
  raise notice 'BENCH realistic save (% bytes, diff included): % ms', sz, round(ms, 1);
  if ms > 1000 then raise exception 'realistic save too slow: % ms', ms; end if;
end $$;
reset role;
do $$ declare t0 timestamptz; ms numeric; ms_same numeric; a jsonb; b jsonb; begin
  if pg_temp.notes('00000000-0000-0000-0000-0000000000b2') not like '%mention|issues:i3|1%' then
    raise exception 'realistic doc: expected the new mention, got %', pg_temp.notes('00000000-0000-0000-0000-0000000000b2'); end if;
  -- identical documents exit at once
  a := pg_temp.real_size_doc(false);
  t0 := clock_timestamp(); perform l10.record_changes('bcs-dm', a, a, null); ms_same := extract(milliseconds from clock_timestamp() - t0);
  raise notice 'BENCH identical documents: % ms', round(ms_same, 2);
  -- worst case: 2000 items per list, every item changed (text, owner, status, milestones, tokens)
  a := jsonb_build_object(
    'issues',   (select jsonb_agg(jsonb_build_object('id','i'||g,'title','t','notes','a','resolved',false)) from generate_series(1,2000) g),
    'todos',    (select jsonb_agg(jsonb_build_object('id','t'||g,'text','a','owner','Unmapped','done',false)) from generate_series(1,2000) g),
    'rocks',    (select jsonb_agg(jsonb_build_object('id','r'||g,'title','a','owner','Test Two','status','on-track','milestones','[]'::jsonb)) from generate_series(1,2000) g),
    'headlines',(select jsonb_agg(jsonb_build_object('id','h'||g,'text','a')) from generate_series(1,2000) g));
  b := jsonb_build_object(
    'issues',   (select jsonb_agg(jsonb_build_object('id','i'||g,'title','t','notes','a @[T|00000000-0000-0000-0000-0000000000b2]','resolved',true)) from generate_series(1,2000) g),
    'todos',    (select jsonb_agg(jsonb_build_object('id','t'||g,'text','a @[T|00000000-0000-0000-0000-0000000000b3]','owner','Test Two','done',false)) from generate_series(1,2000) g),
    'rocks',    (select jsonb_agg(jsonb_build_object('id','r'||g,'title','a','owner','Test Two','status','off-track','milestones','[{"id":"m","text":"x","done":false}]'::jsonb)) from generate_series(1,2000) g),
    'headlines',(select jsonb_agg(jsonb_build_object('id','h'||g,'text','a @[T|00000000-0000-0000-0000-0000000000b2]')) from generate_series(1,2000) g));
  delete from app.notifications;
  t0 := clock_timestamp(); perform l10.record_changes('bcs-dm', a, b, '00000000-0000-0000-0000-0000000000b4'); ms := extract(milliseconds from clock_timestamp() - t0);
  raise notice 'BENCH worst case (8000 items, all changed, % bytes): % ms, % notes', octet_length(b::text), round(ms, 0), (select count(*) from app.notifications);
  if ms > 15000 then raise exception 'worst case too slow: % ms', ms; end if;
  -- worst case with NOTHING changed per item but lists "different" only by order
  delete from app.notifications;
  t0 := clock_timestamp(); perform l10.record_changes('bcs-dm', b, (select jsonb_object_agg(k, (select jsonb_agg(e order by ord desc) from jsonb_array_elements(v) with ordinality x(e, ord))) from jsonb_each(b) j(k, v)), '00000000-0000-0000-0000-0000000000b4'); ms := extract(milliseconds from clock_timestamp() - t0);
  raise notice 'BENCH 8000 items reordered, none changed: % ms, % notes', round(ms, 0), (select count(*) from app.notifications);
  if (select count(*) from app.notifications) <> 0 then raise exception 'reordering alone must notify nothing'; end if;
end $$;

-- 17. Who can be picked: only people who can open the meeting, only for someone who can open it; no emails.
reset role;
delete from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000b3' and role = 'meeting_bcs_dm';
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000b1', 'Test One'),
  ('00000000-0000-0000-0000-0000000000b3', 'Test Three'),
  ('00000000-0000-0000-0000-0000000000b4', 'Test Four Admin');
set role authenticated;
select pg_temp.as_user(:'U1');
do $$ declare names text; begin
  select string_agg(name, ',' order by name) into names from public.l10_meeting_people('leadership');
  if names <> 'Test Four Admin,Test One,Test Three,Test Two' then raise exception 'people of leadership: %', names; end if;
  if (select count(*) from public.l10_meeting_people('leadership') where id = '00000000-0000-0000-0000-0000000000b5') <> 0 then raise exception 'other meeting member listed'; end if;
end $$;
select pg_temp.expect_error($$select * from public.l10_meeting_people('maintenance')$$, '42501');
select pg_temp.expect_error($$select * from public.l10_meeting_people('nope')$$, '22023');
select pg_temp.as_user(:'U6');
select pg_temp.expect_error($$select * from public.l10_meeting_people('leadership')$$, '42501');
-- a member whose role expired disappears; a person with no known name is left out
reset role;
update app.user_roles set expires_at = now() - interval '1 minute' where user_id = '00000000-0000-0000-0000-0000000000b3' and role = 'meeting_leadership';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b7', 'n7@example.test');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b7', 'meeting_leadership');
set role authenticated;
select pg_temp.as_user(:'U1');
do $$ declare names text; begin
  select string_agg(name, ',' order by name) into names from public.l10_meeting_people('leadership');
  if names <> 'Test Four Admin,Test One,Test Two' then raise exception 'expired / nameless handling: %', names; end if;
  if exists (select 1 from public.l10_meeting_people('leadership') where name like '%@%') then raise exception 'an email leaked'; end if;
end $$;
reset role;
set role anon;
select pg_temp.expect_error($$select * from public.l10_meeting_people('leadership')$$, '42501');
reset role;

-- 14. Per-person issue ranking (issue.votes, keyed by sign-in id) never notifies anyone: adding, changing and clearing
-- votes, and dropping the old shared issue.rank, leave the issue's title, notes and resolved flag unchanged, which is
-- all the recorder reads for issues. A mention already in the notes is not repeated by a vote save.
reset role;
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'meeting_bcs_gm'),
  ('00000000-0000-0000-0000-0000000000b2', 'meeting_bcs_gm');
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('bcs-gm', 0, '{"issues":[{"id":"v1","title":"Vote test","notes":"see @[Test Two|00000000-0000-0000-0000-0000000000b2]","resolved":false,"rank":1}]}');
reset role;
select pg_temp.clear();
set role authenticated;
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('bcs-gm', 1, '{"issues":[{"id":"v1","title":"Vote test","notes":"see @[Test Two|00000000-0000-0000-0000-0000000000b2]","resolved":false,"rank":1,"votes":{"00000000-0000-0000-0000-0000000000b1":{"rank":1,"name":"Test"}}}]}');
select pg_temp.as_user(:'U2');
select public.l10_save_meeting('bcs-gm', 2, '{"issues":[{"id":"v1","title":"Vote test","notes":"see @[Test Two|00000000-0000-0000-0000-0000000000b2]","resolved":false,"rank":1,"votes":{"00000000-0000-0000-0000-0000000000b1":{"rank":1,"name":"Test"},"00000000-0000-0000-0000-0000000000b2":{"rank":2,"name":"Test"}}}]}');
select public.l10_save_meeting('bcs-gm', 3, '{"issues":[{"id":"v1","title":"Vote test","notes":"see @[Test Two|00000000-0000-0000-0000-0000000000b2]","resolved":false,"votes":{"00000000-0000-0000-0000-0000000000b1":{"rank":1,"name":"Test"}}}]}');
select pg_temp.as_user(:'U1');
select public.l10_save_meeting('bcs-gm', 4, '{"issues":[{"id":"v1","title":"Vote test","notes":"see @[Test Two|00000000-0000-0000-0000-0000000000b2]","resolved":false,"votes":{}}]}');
reset role;
do $$ begin
  if (select count(*) from app.notifications) <> 0 then
    raise exception 'ranking votes created notifications: %', (select string_agg(recipient || ':' || kind || '|' || item_id, ';') from app.notifications);
  end if;
  -- The votes are stored as sent (the recorder does not rewrite the issue).
  if (select data #> '{issues,0,votes}' from l10.meeting_state where meeting_key = 'bcs-gm') <> '{}'::jsonb then raise exception 'votes not stored as sent'; end if;
end $$;

\o
select 'notifications tests passed';
