-- Listed attendees everywhere a meeting's people are listed (20261222120000_l10_meeting_members_notify). SYNTHETIC
-- data only: invented names. Run after every L10 migration (supabase/tests/run_l10_partner_tests.sh). Every check raises
-- on failure.
--
-- 20261219120000 made a meeting's listed attendees (l10.meeting_members) members: they open it and hear of its time
-- changes. Activity notes, "a recap is saved", the meeting's people and the calendar's "my team" still read only the
-- meeting role, so a listed attendee without the role was left out of all four.
\set ON_ERROR_STOP on
\o /dev/null

-- On the Leadership L10 (invented): rh holds meeting_leadership and saves; listed has no role but is on the list; both
-- holds the role AND is listed (counted once); out has no role and is not listed; admin is a hub_admin who is not
-- listed (opens every meeting, attends none); dm is listed on the STC DM L10 only.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'mn-rh@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'mn-listed@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'mn-both@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e4', 'mn-out@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e5', 'mn-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e6', 'mn-dm@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000e1', 'Rowan Holder'),
  ('00000000-0000-0000-0000-0000000000e2', 'Lane Listed'),
  ('00000000-0000-0000-0000-0000000000e3', 'Bo Both'),
  ('00000000-0000-0000-0000-0000000000e4', 'Oak Outside'),
  ('00000000-0000-0000-0000-0000000000e5', 'Ari Admin'),
  ('00000000-0000-0000-0000-0000000000e6', 'Dale District');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e3', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000e5', 'hub_admin');
-- The page's list for the test (the migration's real list stays; these invented names are added beside it).
insert into l10.meeting_members (meeting_key, name) values
  ('leadership', 'Lane Listed'), ('leadership', 'bo both'), ('stc-dm', 'Dale District');

create function pg_temp.notes(uid text) returns text language sql as $$
  select coalesce(string_agg(kind || '|' || item_id || '|' || count, ';' order by kind, item_id), '')
  from app.notifications where recipient = uid::uuid and kind <> 'recap_saved' $$;
create function pg_temp.recaps(uid text) returns integer language sql as $$
  select count(*)::integer from app.notifications where recipient = uid::uuid and kind = 'recap_saved' $$;
create function pg_temp.expect(uid text, want text, label text) returns void language plpgsql as $$
begin
  if pg_temp.notes(uid) <> want then raise exception '%: expected "%" but got "%"', label, want, pg_temp.notes(uid); end if;
end $$;
-- Saves as rh on top of the current version.
create function pg_temp.save(doc text) returns void language plpgsql as $$
declare v integer;
begin
  select coalesce(max(version), 0) into v from l10.meeting_state where meeting_key = 'leadership';
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', false);
  perform public.l10_save_meeting('leadership', v, doc::jsonb);
  perform set_config('role', 'postgres', true);
end $$;

-- 1. Activity notes (l10.record_changes_inner): an issue is added, then solved. The listed attendee is told of both;
--    the one who holds the role and is listed is told once; never the saver, the outsider or the STC DM. (The hub admin
--    is, since 20261223120000.)
delete from app.notifications;
select pg_temp.save('{"issues":[{"id":"i1","title":"Freezer alarm","notes":"","resolved":false}]}');
select pg_temp.save('{"issues":[{"id":"i1","title":"Freezer alarm","notes":"","resolved":true}]}');
do $$ begin
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e2', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'listed attendee');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e3', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'role holder who is also listed');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e1', '', 'the saver');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e4', '', 'outsider');
  -- Changed on purpose by 20261223120000_l10_admins_hear_every_meeting: every hub admin now hears of every meeting
  -- (the owner, 28 Nov 2026: "i still need to get notified even if im not"); it was '' here before.
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e5', 'issue_added|issues:i1|1;issue_solved|issues:i1|1', 'admin who is not listed');
  perform pg_temp.expect('00000000-0000-0000-0000-0000000000e6', '', 'another meeting''s listed attendee');
end $$;

-- 2. "A recap is saved" (l10.record_recap): the listed attendee and the listed role holder, each once.
delete from app.notifications;
select l10.record_recap('leadership', '00000000-0000-4000-8000-00000000f001', 4.5, 3, '00000000-0000-0000-0000-0000000000e1');
do $$ begin
  if pg_temp.recaps('00000000-0000-0000-0000-0000000000e2') <> 1 then raise exception 'recap: listed attendee not told'; end if;
  if pg_temp.recaps('00000000-0000-0000-0000-0000000000e3') <> 1 then raise exception 'recap: role holder who is listed not told once'; end if;
  if pg_temp.recaps('00000000-0000-0000-0000-0000000000e1') <> 0 then raise exception 'recap: the saver was told'; end if;
  if pg_temp.recaps('00000000-0000-0000-0000-0000000000e4') <> 0 then raise exception 'recap: outsider told'; end if;
  if pg_temp.recaps('00000000-0000-0000-0000-0000000000e6') <> 0 then raise exception 'recap: another meeting''s attendee told'; end if;
end $$;

-- 3. The meeting's people (l10._meeting_people_as, behind l10_meeting_people and l10_partner_meeting_people): the
--    listed attendee is there, everyone once; the outsider and the other meeting's attendee are not.
do $$
declare ids uuid[] := array(select p.id from l10._meeting_people_as('00000000-0000-0000-0000-0000000000e1', 'leadership') p);
begin
  if not '00000000-0000-0000-0000-0000000000e2'::uuid = any(ids) then raise exception 'people: listed attendee missing: %', ids; end if;
  if not '00000000-0000-0000-0000-0000000000e1'::uuid = any(ids) then raise exception 'people: role holder missing'; end if;
  if not '00000000-0000-0000-0000-0000000000e5'::uuid = any(ids) then raise exception 'people: hub admin missing (as before)'; end if;
  if (select count(*) from unnest(ids) i where i = '00000000-0000-0000-0000-0000000000e3') <> 1 then raise exception 'people: listed role holder not exactly once'; end if;
  if '00000000-0000-0000-0000-0000000000e4'::uuid = any(ids) then raise exception 'people: outsider listed'; end if;
  if '00000000-0000-0000-0000-0000000000e6'::uuid = any(ids) then raise exception 'people: another meeting''s attendee listed'; end if;
  if cardinality(ids) <> (select count(distinct i) from unnest(ids) i) then raise exception 'people: duplicates %', ids; end if;
  -- A listed attendee may read the meeting's people too.
  if not exists (select 1 from l10._meeting_people_as('00000000-0000-0000-0000-0000000000e2', 'leadership')) then
    raise exception 'people: listed attendee cannot read them'; end if;
end $$;

-- 4. The calendar's "my team" (app._calendar_team_of): listed attendees and role holders of a shared meeting, both ways.
do $$
declare
  of_listed uuid[] := array(select app._calendar_team_of('00000000-0000-0000-0000-0000000000e2'));
  of_holder uuid[] := array(select app._calendar_team_of('00000000-0000-0000-0000-0000000000e1'));
begin
  if not '00000000-0000-0000-0000-0000000000e1'::uuid = any(of_listed) then raise exception 'team of listed: role holder missing: %', of_listed; end if;
  if not '00000000-0000-0000-0000-0000000000e3'::uuid = any(of_listed) then raise exception 'team of listed: listed role holder missing'; end if;
  if '00000000-0000-0000-0000-0000000000e2'::uuid = any(of_listed) then raise exception 'team of listed: themselves'; end if;
  if not '00000000-0000-0000-0000-0000000000e2'::uuid = any(of_holder) then raise exception 'team of holder: listed attendee missing: %', of_holder; end if;
  if (select count(*) from unnest(of_holder) i where i = '00000000-0000-0000-0000-0000000000e3') <> 1 then raise exception 'team of holder: not exactly once'; end if;
  if '00000000-0000-0000-0000-0000000000e4'::uuid = any(of_holder) or '00000000-0000-0000-0000-0000000000e5'::uuid = any(of_holder)
     or '00000000-0000-0000-0000-0000000000e6'::uuid = any(of_holder) then raise exception 'team of holder: someone who shares no meeting: %', of_holder; end if;
  if exists (select 1 from app._calendar_team_of('00000000-0000-0000-0000-0000000000e4')) then raise exception 'outsider has a team'; end if;
end $$;

\o
select 'l10_meeting_members_notify_test passed';
