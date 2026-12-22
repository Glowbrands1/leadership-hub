-- Taking a person off a meeting, and archiving a meeting (20270108120000). SYNTHETIC accounts only. Raises on failure.
\set ON_ERROR_STOP on
\o /dev/null

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ra-admin@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'ra-listed@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'ra-role@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000b2', 'Colene Schildt'), ('00000000-0000-0000-0000-0000000000b3', 'DJ Wade');
insert into app.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'hub_admin'),
  ('00000000-0000-0000-0000-0000000000b3', 'meeting_crunch'), ('00000000-0000-0000-0000-0000000000b3', 'meeting_bcs_dm');
update l10.meetings set schedule_weekday = 1, schedule_time = '09:00', schedule_minutes = 30 where key = 'crunch';

create function pg_temp.as_user(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) $$;
create function pg_temp.refused(q text, code text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate <> code then raise exception '% gave %, not %', q, sqlstate, code; end if; return; end;
  raise exception 'not refused: %', q;
end $$;

set role authenticated;
-- 1. Someone who is not an admin: only themselves, and not back again.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.refused($q$select public.l10_set_attendee_removed('hr', 'Marissa Lempka', true)$q$, '42501');
select pg_temp.refused($q$select public.l10_set_attendee_removed('crunch', 'DJ Wade', true)$q$, '42501');
select pg_temp.refused($q$select public.l10_set_meeting_archived('hr', true)$q$, '42501');
select public.l10_set_attendee_removed('hr', 'Colene Schildt', true);
do $$ begin
  if exists (select 1 from public.l10_my_meetings() where key = 'hr') then raise exception 'still opens HR'; end if;
  if not exists (select 1 from public.l10_my_meetings() where key = 'bcs-dm') then raise exception 'lost another meeting'; end if;
end $$;
select pg_temp.refused($q$select public.l10_set_attendee_removed('hr', 'Colene Schildt', false)$q$, '42501');

-- 2. An admin removes someone who also holds the role, sees who is off, and adds them back.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.l10_set_attendee_removed('crunch', 'DJ Wade', true);
select pg_temp.refused($q$select public.l10_set_attendee_removed('crunch', 'Nobody Here', true)$q$, '22023');
do $$ begin
  if (select string_agg(meeting_key || ':' || name, ',' order by meeting_key) from public.l10_attendee_removals()) <> 'crunch:DJ Wade,hr:Colene Schildt' then raise exception 'removals list'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  if exists (select 1 from public.l10_my_meetings() where key = 'crunch') then raise exception 'the role still opens Crunch'; end if;
  if not exists (select 1 from public.l10_my_meetings() where key = 'bcs-dm') then raise exception 'lost another role'; end if;
  if exists (select 1 from public.l10_attendee_removals()) then raise exception 'reads removals of a meeting they cannot open'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.l10_set_attendee_removed('crunch', 'DJ Wade', false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  if not exists (select 1 from public.l10_my_meetings() where key = 'crunch') then raise exception 'added back but cannot open'; end if;
end $$;
-- The last person cannot be taken off.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.l10_set_attendee_removed('hr', 'Paulyne Camacho', true);
select pg_temp.refused($q$select public.l10_set_attendee_removed('hr', 'Marissa Lempka', true)$q$, '22023');

-- 3. Archive: nobody opens it, not even the admin; it is on no calendar; restoring brings it all back.
do $$
declare before integer := jsonb_array_length((select public.l10_my_calendar('2026-12-01', '2026-12-31')));
begin
  if before = 0 then raise exception 'nothing on the calendar to check'; end if;
  perform public.l10_set_meeting_archived('crunch', true);
  if exists (select 1 from public.l10_my_meetings() where key = 'crunch') then raise exception 'archived but listed'; end if;
  if (select public.l10_my_calendar('2026-12-01', '2026-12-31'))::text like '%"crunch"%' then raise exception 'archived but on the calendar'; end if;
  if (select count(*) from public.l10_my_meetings()) <> 10 then raise exception 'another meeting went too'; end if;
  if (select string_agg(key, ',') from public.l10_archived_meetings()) <> 'crunch' then raise exception 'archived list'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
do $$ begin
  if exists (select 1 from public.l10_my_meetings() where key = 'crunch') or exists (select 1 from public.l10_archived_meetings()) then raise exception 'an attendee sees an archived meeting'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.l10_set_meeting_archived('crunch', false);
do $$ begin
  if not exists (select 1 from public.l10_my_meetings() where key = 'crunch') or (select public.l10_my_calendar('2026-12-01', '2026-12-31'))::text not like '%"crunch"%' then raise exception 'not restored'; end if;
end $$;
reset role;

-- 4. Remove, then add back, a Group B account (salon_viewer + meeting_maintenance): exactly the roles it had, every column.
--    The Hub's sign-in rules open /meetings/maintenance by that role (src/lib/meetings/remove-add-back.test.ts).
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b4', 'ra-groupb@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b5', 'ra-norole@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000b4', 'Gil Groupb'), ('00000000-0000-0000-0000-0000000000b5', 'Nia Norole');
insert into l10.meeting_members (meeting_key, name) values ('maintenance', 'Gil Groupb'), ('maintenance', 'Nia Norole');
insert into app.user_roles (user_id, role, granted_at, granted_by, expires_at, note) values
  ('00000000-0000-0000-0000-0000000000b4', 'salon_viewer', '2026-01-02', null, null, 'salon'),
  ('00000000-0000-0000-0000-0000000000b4', 'meeting_maintenance', '2026-01-03', '00000000-0000-0000-0000-0000000000b1', '2099-01-01', 'group b'),
  ('00000000-0000-0000-0000-0000000000b5', 'salon_viewer', '2026-01-02', null, null, null);
create temp table roles_before as select * from app.user_roles;
create function pg_temp.roles_changed() returns boolean language sql as $$
  select exists ((select * from app.user_roles except select * from roles_before) union all (select * from roles_before except select * from app.user_roles)) $$;

do $$
declare
  gil uuid := '00000000-0000-0000-0000-0000000000b4';
  adm text := '00000000-0000-0000-0000-0000000000b1';
begin
  for i in 1..2 loop  -- twice: a second remove and add back works the same
    perform pg_temp.as_user(adm);
    perform public.l10_set_attendee_removed('maintenance', 'Gil Groupb', true);
    perform public.l10_set_attendee_removed('maintenance', 'Gil Groupb', true);  -- pressed twice: the saved role is kept
    if (select string_agg(role, ',' order by role) from app.user_roles where user_id = gil) <> 'salon_viewer' then raise exception 'removed: wrong roles'; end if;
    if app.has_role_for(gil, 'meeting_maintenance') then raise exception 'removed but still opens Maintenance'; end if;
    perform public.l10_set_attendee_removed('maintenance', 'Gil Groupb', false);
    if pg_temp.roles_changed() then raise exception 'add back: not exactly the roles from before'; end if;
    if not app.has_role_for(gil, 'meeting_maintenance') then raise exception 'added back but cannot open Maintenance'; end if;
  end loop;
  -- They take themselves off, and an admin adds them back: the same.
  perform pg_temp.as_user(gil::text);
  perform public.l10_set_attendee_removed('maintenance', 'Gil Groupb', true);
  perform pg_temp.as_user(adm);
  perform public.l10_set_attendee_removed('maintenance', 'Gil Groupb', false);
  if pg_temp.roles_changed() then raise exception 'self-removal, add back: not the same roles'; end if;
  -- Someone who never had the role is not given one.
  perform public.l10_set_attendee_removed('maintenance', 'Nia Norole', true);
  perform public.l10_set_attendee_removed('maintenance', 'Nia Norole', false);
  if pg_temp.roles_changed() then raise exception 'a role was given to someone who had none'; end if;
  if exists (select 1 from l10.attendee_removed_roles) then raise exception 'saved roles left behind'; end if;
end $$;

-- 5. Someone whose only active role is this meeting cannot take themselves off (they would lose the whole Hub). An expired
--    role does not count as another. With a second active role they can. A hub admin can remove them either way.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b6', 'ra-only@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b7', 'ra-two@example.test', now());
insert into app.person_names (user_id, name) values
  ('00000000-0000-0000-0000-0000000000b6', 'Ona Onlyrole'), ('00000000-0000-0000-0000-0000000000b7', 'Tia Tworoles');
insert into l10.meeting_members (meeting_key, name) values ('bcs-gm', 'Ona Onlyrole'), ('bcs-gm', 'Tia Tworoles');
insert into app.user_roles (user_id, role, expires_at) values
  ('00000000-0000-0000-0000-0000000000b6', 'meeting_bcs_gm', null),
  ('00000000-0000-0000-0000-0000000000b6', 'salon_viewer', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000b7', 'meeting_bcs_gm', null),
  ('00000000-0000-0000-0000-0000000000b7', 'meeting_bcs_dm', null);
truncate roles_before;
insert into roles_before select * from app.user_roles;
grant select on roles_before to authenticated;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b6');
select pg_temp.refused($q$select public.l10_set_attendee_removed('bcs-gm', 'Ona Onlyrole', true)$q$, 'L1001');
do $$ begin
  if (select array_agg(n) from public.l10_attendees_only_access('bcs-gm') n) is distinct from array['Ona Onlyrole'] then raise exception 'only access: themselves'; end if;
  if not exists (select 1 from public.l10_my_meetings() where key = 'bcs-gm') then raise exception 'refused but lost the meeting'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b7');
do $$ begin
  if exists (select 1 from public.l10_attendees_only_access('bcs-gm')) then raise exception 'told about someone else''s access'; end if;
end $$;
select public.l10_set_attendee_removed('bcs-gm', 'Tia Tworoles', true);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.l10_set_attendee_removed('bcs-gm', 'Tia Tworoles', false);
do $$ begin
  if (select array_agg(n) from public.l10_attendees_only_access('bcs-gm') n) is distinct from array['Ona Onlyrole'] then raise exception 'only access: for an admin'; end if;
end $$;
select public.l10_set_attendee_removed('bcs-gm', 'Ona Onlyrole', true);
reset role;
do $$ begin
  if exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-0000000000b6' and (expires_at is null or expires_at > now())) then raise exception 'the admin could not remove them'; end if;
end $$;
set role authenticated;
select public.l10_set_attendee_removed('bcs-gm', 'Ona Onlyrole', false);
reset role;
do $$ begin
  if pg_temp.roles_changed() then raise exception 'not the same roles after the admin added them back'; end if;
end $$;
\o
select 'l10 remove attendee / archive meeting tests passed';
