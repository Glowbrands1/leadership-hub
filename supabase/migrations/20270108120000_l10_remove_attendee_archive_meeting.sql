-- L10: take a person off a meeting, and archive a meeting (Pau, 17 Dec 2026: "can we also have the option to remove people
-- from meeting like myself"; "also add an option to remove a meeting"; "or archive").
--
-- 1. l10.attendee_removals: names taken off a meeting's list. l10.meeting_members stays equal to config.ts MEMBERS (a later
--    migration may insert the whole list again), so a removal is its own row and l10.user_is_listed leaves it out: opening
--    the meeting, its notes and its calendar team all follow. The person's own role for that one meeting is taken away too,
--    and kept in l10.attendee_removed_roles. Adding them back deletes the removal and puts back exactly those roles: being
--    listed opens the meeting in the database, but the Hub's sign-in rules (src/lib/hub-auth.ts) let a salon_viewer into
--    the Maintenance L10 by the role meeting_maintenance. A hub admin still opens every meeting.
--    Who may: a hub admin for anyone; anyone for themselves, unless this meeting's role is their only active role, because
--    without it they lose the whole Hub (Pau, 17 Dec 2026). Only a hub admin adds someone back.
-- 2. l10.meeting_archive: an archived meeting opens for nobody (app.has_role_for, admins included) and is on no calendar.
--    Nothing is deleted: its page, history and recaps are there again when a hub admin restores it. Hub admins only.
-- Nobody is removed and nothing is archived by this migration.
--
-- Rollback: first add everyone back (l10.attendee_removed_roles holds their roles). Then put back l10.user_is_listed and app.has_role_for (20261219120000), public.l10_my_calendar (20261212120000) and
-- l10._partner_calendar_keys (20261216120000), then drop the new public functions, l10.is_archived, l10._is_only_access, l10._user_is_named and
-- the three tables.

create table l10.attendee_removals (
  meeting_key text        not null references l10.meetings (key) on delete cascade,
  name        text        not null check (length(btrim(name)) between 1 and 80),
  removed_at  timestamptz not null default now(),
  removed_by  uuid        references auth.users (id) on delete set null,
  primary key (meeting_key, name)
);
-- The meeting role each removed person held, as it was, so adding them back restores the same row. Only accounts that had it.
create table l10.attendee_removed_roles (
  meeting_key text        not null,
  name        text        not null,
  user_id     uuid        not null references auth.users (id) on delete cascade,
  role        text        not null references app.roles (role) on delete cascade,
  granted_at  timestamptz not null,
  granted_by  uuid        references auth.users (id) on delete set null,
  expires_at  timestamptz,
  note        text,
  primary key (meeting_key, name, user_id, role),
  foreign key (meeting_key, name) references l10.attendee_removals (meeting_key, name) on delete cascade
);
create table l10.meeting_archive (
  meeting_key text        primary key references l10.meetings (key) on delete cascade,
  archived_at timestamptz not null default now(),
  archived_by uuid        references auth.users (id) on delete set null
);
alter table l10.attendee_removals enable row level security;
alter table l10.attendee_removed_roles enable row level security;
alter table l10.meeting_archive enable row level security;
revoke all on l10.attendee_removals, l10.attendee_removed_roles, l10.meeting_archive from public, anon, authenticated;
grant all on l10.attendee_removals, l10.attendee_removed_roles, l10.meeting_archive to service_role;

create function l10.is_archived(p_key text)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from l10.meeting_archive a where a.meeting_key = p_key) $$;
revoke all on function l10.is_archived(text) from public, anon, authenticated, service_role;

-- True when p_name is this account's name (the same two places l10.user_is_listed looks).
create function l10._user_is_named(p_user uuid, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_user is not null and p_name is not null and (
    lower(btrim(p_name)) = lower(btrim(coalesce(l10.display_name_known(p_user), '')))
    or exists (select 1 from app.person_names pn where pn.user_id = p_user and pn.name_key = lower(btrim(p_name))))
$$;
revoke all on function l10._user_is_named(uuid, text) from public, anon, authenticated, service_role;

-- True when an account with this name has this meeting's role and no other active role: without it, no Hub at all.
create function l10._is_only_access(p_key text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from app.user_roles ur
    where ur.role = l10.role_for(p_key) and (ur.expires_at is null or ur.expires_at > now())
      and l10._user_is_named(ur.user_id, p_name)
      and not exists (select 1 from app.user_roles o
                       where o.user_id = ur.user_id and o.role <> ur.role and (o.expires_at is null or o.expires_at > now())))
$$;
revoke all on function l10._is_only_access(text, text) from public, anon, authenticated, service_role;

create or replace function l10.user_is_listed(p_user uuid, p_key text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare shown text;
begin
  if p_user is null or p_key is null then return false; end if;
  shown := lower(btrim(coalesce(l10.display_name_known(p_user), '')));
  return exists (
    select 1 from l10.meeting_members mm
    where mm.meeting_key = p_key
      and not exists (select 1 from l10.attendee_removals r where r.meeting_key = mm.meeting_key and r.name = mm.name)
      and (lower(btrim(mm.name)) = shown
           or exists (select 1 from app.person_names pn where pn.user_id = p_user and pn.name_key = lower(btrim(mm.name)))));
end;
$$;
revoke all on function l10.user_is_listed(uuid, text) from public, anon, authenticated, service_role;

create or replace function app.has_role_for(p_user uuid, wanted text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare k text;
begin
  if p_user is null then return false; end if;
  if wanted like 'meeting\_%' then
    select m.key into k from l10.meetings m where l10.role_for(m.key) = wanted;
    -- An archived meeting opens for nobody, admins included, until it is restored.
    if k is not null and l10.is_archived(k) then return false; end if;
  end if;
  if exists (
    select 1 from app.user_roles ur
    where ur.user_id = p_user
      and ur.role in (wanted, 'hub_admin')
      and (ur.expires_at is null or ur.expires_at > now())) then
    return true;
  end if;
  -- A meeting role also holds for the meeting's listed attendees.
  return k is not null and l10.user_is_listed(p_user, k);
end;
$$;
revoke all on function app.has_role_for(uuid, text) from public, anon, authenticated, service_role;

-- The calendars: the same readers, given only the meetings that are not archived (l10._calendar_as is unchanged; its null
-- list means every meeting).
create or replace function public.l10_my_calendar(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select l10._calendar_as((select auth.uid()),
    (select coalesce(array_agg(m.key), '{}'::text[]) from l10.meetings m where not l10.is_archived(m.key)), p_from, p_to)
$$;
revoke all on function public.l10_my_calendar(date, date) from public, anon;
grant execute on function public.l10_my_calendar(date, date) to authenticated;

create or replace function l10._partner_calendar_keys(p_partner text)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(k order by k), '{}'::text[]) from (
    select meeting_key as k from l10.partner_meetings where partner_id = p_partner
    union
    select meeting_key from l10.partner_calendar_meetings where partner_id = p_partner) s
  where not l10.is_archived(k)
$$;
revoke all on function l10._partner_calendar_keys(text) from public, anon, authenticated, service_role;

-- The names taken off the meetings this person may open.
create function public.l10_attendee_removals()
returns table (meeting_key text, name text)
language sql stable security definer set search_path = ''
as $$
  select r.meeting_key, r.name from l10.attendee_removals r
  where app.has_role_for((select auth.uid()), l10.role_for(r.meeting_key)) order by 1, 2
$$;

-- The same for Ask Sunny / Ask Bubbles: only the partner's own meetings, only ones this person may open.
create function public.l10_partner_attendee_removals(p_partner text, p_email text)
returns table (meeting_key text, name text)
language sql stable security definer set search_path = ''
as $$
  select r.meeting_key, r.name from l10.attendee_removals r
  where (exists (select 1 from l10.partner_meetings pm where pm.partner_id = p_partner and pm.meeting_key = r.meeting_key)
         or exists (select 1 from l10.partner_calendar_meetings pc where pc.partner_id = p_partner and pc.meeting_key = r.meeting_key))
    and app.has_role_for(l10._partner_user(p_email), l10.role_for(r.meeting_key)) order by 1, 2
$$;

create function public.l10_set_attendee_removed(p_meeting_key text, p_name text, p_removed boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  is_admin boolean := app.has_role_for(me, 'hub_admin');
begin
  if p_removed is null or not exists (select 1 from l10.meeting_members mm where mm.meeting_key = p_meeting_key and mm.name = p_name) then
    raise exception 'not an attendee of this meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(me, l10.role_for(p_meeting_key))
     or not (is_admin or (p_removed and l10._user_is_named(me, p_name))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_removed and not is_admin and l10._is_only_access(p_meeting_key, p_name) then
    raise exception 'this meeting is their only access to the Hub' using errcode = 'L1001';
  end if;
  -- One change at a time per meeting, so two people leaving at once cannot empty it.
  perform 1 from l10.meetings where key = p_meeting_key for update;
  if not p_removed then
    -- The same roles as before, then forget the removal (its saved roles go with it). One granted since is left as it is.
    insert into app.user_roles (user_id, role, granted_at, granted_by, expires_at, note)
    select rr.user_id, rr.role, rr.granted_at, rr.granted_by, rr.expires_at, rr.note
      from l10.attendee_removed_roles rr where rr.meeting_key = p_meeting_key and rr.name = p_name
    on conflict (user_id, role) do nothing;
    delete from l10.attendee_removals where meeting_key = p_meeting_key and name = p_name;
    return;
  end if;
  if not exists (
    select 1 from l10.meeting_members mm
    where mm.meeting_key = p_meeting_key and mm.name <> p_name
      and not exists (select 1 from l10.attendee_removals r where r.meeting_key = mm.meeting_key and r.name = mm.name)) then
    raise exception 'a meeting needs at least one person' using errcode = '22023';
  end if;
  insert into l10.attendee_removals (meeting_key, name, removed_by) values (p_meeting_key, p_name, me)
  on conflict (meeting_key, name) do nothing;
  with gone as (
    delete from app.user_roles ur
     where ur.role = l10.role_for(p_meeting_key) and l10._user_is_named(ur.user_id, p_name)
    returning ur.*)
  insert into l10.attendee_removed_roles (meeting_key, name, user_id, role, granted_at, granted_by, expires_at, note)
  select p_meeting_key, p_name, g.user_id, g.role, g.granted_at, g.granted_by, g.expires_at, g.note from gone g
  on conflict (meeting_key, name, user_id, role) do update
    set granted_at = excluded.granted_at, granted_by = excluded.granted_by, expires_at = excluded.expires_at, note = excluded.note;
end;
$$;

-- Attendees whose only active role is this meeting, for the page's messages: every one for a hub admin, only themselves for
-- anyone else.
create function public.l10_attendees_only_access(p_meeting_key text)
returns setof text
language sql stable security definer set search_path = ''
as $$
  select mm.name from l10.meeting_members mm
  where mm.meeting_key = p_meeting_key
    and app.has_role_for((select auth.uid()), l10.role_for(p_meeting_key))
    and (app.has_role_for((select auth.uid()), 'hub_admin') or l10._user_is_named((select auth.uid()), mm.name))
    and l10._is_only_access(p_meeting_key, mm.name)
  order by 1
$$;

-- Archived meetings, for hub admins only (nobody else is told one exists).
create function public.l10_archived_meetings()
returns table (key text, name text, archived_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.key, m.name, a.archived_at from l10.meeting_archive a join l10.meetings m on m.key = a.meeting_key
  where app.has_role_for((select auth.uid()), 'hub_admin') order by m.name
$$;

create function public.l10_set_meeting_archived(p_meeting_key text, p_archived boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare me uuid := (select auth.uid());
begin
  if not app.has_role_for(me, 'hub_admin') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_archived is null or not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if p_archived then
    insert into l10.meeting_archive (meeting_key, archived_by) values (p_meeting_key, me) on conflict (meeting_key) do nothing;
  else
    delete from l10.meeting_archive where meeting_key = p_meeting_key;
  end if;
end;
$$;

revoke all on function public.l10_attendee_removals(), public.l10_set_attendee_removed(text, text, boolean), public.l10_attendees_only_access(text),
  public.l10_archived_meetings(), public.l10_set_meeting_archived(text, boolean),
  public.l10_partner_attendee_removals(text, text) from public, anon, authenticated;
grant execute on function public.l10_attendee_removals(), public.l10_set_attendee_removed(text, text, boolean), public.l10_attendees_only_access(text),
  public.l10_archived_meetings(), public.l10_set_meeting_archived(text, boolean) to authenticated;
grant execute on function public.l10_partner_attendee_removals(text, text) to service_role;
