-- Meeting members tests (20261219120000). SYNTHETIC data only: invented names. Run after every L10 migration
-- (supabase/tests/run_l10_partner_tests.sh). Every check raises on failure.
--
-- The owner, 27 Nov 2026: "there are already attendees there". A meeting's attendees are the people its page lists
-- (MEMBERS) plus its role holders: they open it, and they are told when its time changes; the changer never is.
\set ON_ERROR_STOP on
\o /dev/null

-- On the Leadership L10's list (invented): Avery, Blake and Casey. Casey is a hub_admin and makes the change; Avery and
-- Blake hold no role at all (Blake is matched by a short name). rh: holds meeting_leadership and is also listed (told
-- once). out: no role, not listed. dm: an STC DM attendee, not on the Leadership list.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000c1', 'mm-avery@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'mm-blake@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c3', 'mm-casey@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c4', 'mm-rh@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c5', 'mm-out@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c6', 'mm-dm@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Avery Example'),
  ('00000000-0000-0000-0000-0000000000c2', 'Blake'),
  ('00000000-0000-0000-0000-0000000000c2', 'Blake Sample'),
  ('00000000-0000-0000-0000-0000000000c3', 'Casey Demo'),
  ('00000000-0000-0000-0000-0000000000c4', 'Robin Holder'),
  ('00000000-0000-0000-0000-0000000000c5', 'Outis Nobody'),
  ('00000000-0000-0000-0000-0000000000c6', 'Dana Districts');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000c3', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000c4', 'meeting_leadership'),
  ('00000000-0000-0000-0000-0000000000c6', 'meeting_stc_dm');
-- The page's list for the test (the migration's real list stays; these invented names are added beside it).
insert into l10.meeting_members (meeting_key, name) values
  ('leadership', 'Avery Example'), ('leadership', 'blake sample'), ('leadership', 'Casey Demo'), ('leadership', 'Robin Holder');

create function pg_temp.notes(p_who text) returns setof app.notifications language sql as $$
  select * from app.notifications where recipient = p_who::uuid and kind = 'schedule_changed' order by created_at, id $$;

-- 0. The migration's list equals the page's (spot check; the full comparison is meeting-members-sql.test.ts).
do $$ begin
  -- Changed on purpose 7 Dec 2026 (20261228120000): NE Central's DM left the company, so the STC DM L10 lists two DMs.
  if (select count(*) from l10.meeting_members where meeting_key = 'stc-dm') <> 2 then raise exception 'stc-dm list'; end if;
end $$;

-- 1. Opening: a listed person with no role opens the Leadership L10 (and only it); someone unlisted does not.
do $$ begin
  if not l10.user_can_open('00000000-0000-0000-0000-0000000000c1', 'leadership') then raise exception 'listed Avery cannot open'; end if;
  if not l10.user_can_open('00000000-0000-0000-0000-0000000000c2', 'leadership') then raise exception 'listed Blake cannot open'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000c1', 'stc-dm') then raise exception 'Avery opens a meeting she is not on'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000c5', 'leadership') then raise exception 'an unlisted person opens it'; end if;
  if l10.user_can_open('00000000-0000-0000-0000-0000000000c6', 'leadership') then raise exception 'another meeting''s attendee opens it'; end if;
  if not app.has_role_for('00000000-0000-0000-0000-0000000000c1', 'meeting_leadership') then raise exception 'has_role_for'; end if;
  -- Being listed is never any other role.
  if app.has_role_for('00000000-0000-0000-0000-0000000000c1', 'hub_admin') then raise exception 'listed is not admin'; end if;
  -- No role was granted.
  if exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000c1') then raise exception 'a role was granted'; end if;
end $$;

-- 2. The same through the signed-in path (RLS on l10.meetings) and the calendar (attending).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', false);
do $$ begin
  if not exists (select 1 from l10.meetings where key = 'leadership') then raise exception 'RLS hides it from a listed person'; end if;
  if exists (select 1 from l10.meetings where key = 'stc-dm') then raise exception 'RLS shows stc-dm'; end if;
end $$;
reset role;
do $$
declare r jsonb := l10._calendar_as('00000000-0000-0000-0000-0000000000c1', null, '2026-11-30', '2026-12-06');
begin
  if not exists (select 1 from jsonb_array_elements(r) e where e ->> 'key' = 'leadership' and (e ->> 'attending')::boolean) then
    raise exception 'calendar: listed person not attending: %', r; end if;
end $$;

-- 3. The Leadership L10's time changes (by Casey, an admin on the list): Avery, Blake and the role holder are each told
--    once; Casey, the unlisted person and the other meeting's attendee are not.
delete from app.notifications;
select l10._set_schedule_as('00000000-0000-0000-0000-0000000000c3', 'leadership', 1::smallint, '08:15'::time, 75::smallint);
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000c3', 'leadership', '2026-11-30', '10:30'::time, null, false);
do $$ begin
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000c1')) <> 2 then raise exception 'Avery: %', (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000c1')); end if;
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000c2')) <> 2 then raise exception 'Blake not told'; end if;
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000c4')) <> 2 then raise exception 'role holder (also listed) not told exactly once per change'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000c3')) then raise exception 'the changer was told'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000c5')) then raise exception 'an unlisted person was told'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000c6')) then raise exception 'another meeting''s attendee was told'; end if;
end $$;

-- 4. A listed person with no role may change its time too (attendees may), and Casey is then told.
delete from app.notifications;
select l10._set_occurrence_as('00000000-0000-0000-0000-0000000000c1', 'leadership', '2026-12-07', '11:00'::time, null, false);
do $$ begin
  if (select count(*) from pg_temp.notes('00000000-0000-0000-0000-0000000000c3')) <> 1 then raise exception 'Casey not told of Avery''s change'; end if;
  if exists (select 1 from pg_temp.notes('00000000-0000-0000-0000-0000000000c1')) then raise exception 'Avery told of her own change'; end if;
end $$;

\o
select 'l10_meeting_members_test passed';
