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
  if (select count(*) from public.l10_my_meetings()) <> 9 then raise exception 'another meeting went too'; end if;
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
\o
select 'l10 remove attendee / archive meeting tests passed';
