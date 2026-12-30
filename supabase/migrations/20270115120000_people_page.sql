-- The People page (Madeline, 28 Dec 2026: one page to add, edit and remove users, set their role and permissions, and put
-- them on L10 meetings). Hub admins only; every function below checks hub_admin itself, as the signed-in person. No
-- service key: only creating a login, blocking one and setting a temporary password need Supabase Auth's admin API
-- (src/lib/people/auth-admin.server.ts).
--
-- 1. l10.meeting_members.from_page: people put on a meeting from the page. The rest of the list is config.ts MEMBERS, as
--    before. A later migration that rewrites the list must keep these rows (meeting-members-sql.test.ts checks).
-- 2. app.disabled_people: an account that was turned off, with the roles and meetings it had, so turning it back on puts
--    back exactly those. Nothing is deleted: scorecards, recaps, to-dos and history stay.
-- 3. app.people_changes: who changed whom, and what it was before.
-- Nobody's access is changed by this migration.
--
-- Rollback: drop the public.people_* and *_attendee_additions functions, app._person_state, the two tables and the column.
-- Turn everyone in app.disabled_people back on first.

alter table l10.meeting_members add column from_page boolean not null default false;

create table app.disabled_people (
  user_id     uuid        primary key references auth.users (id) on delete cascade,
  disabled_at timestamptz not null default now(),
  disabled_by uuid        references auth.users (id) on delete set null,
  roles       jsonb       not null default '[]',
  -- [{"meeting": key, "name": the name taken off its list}]
  meetings    jsonb       not null default '[]'
);
create table app.people_changes (
  id       bigint      generated always as identity primary key,
  at       timestamptz not null default now(),
  -- Plain uuids: the record outlives the accounts.
  actor_id uuid        not null,
  user_id  uuid        not null,
  what     text        not null check (what in ('saved', 'disabled', 'enabled', 'password')),
  before   jsonb,
  after    jsonb
);
create index people_changes_user on app.people_changes (user_id, at desc);
alter table app.disabled_people enable row level security;
alter table app.people_changes enable row level security;
revoke all on app.disabled_people, app.people_changes from public, anon, authenticated;
grant select on app.disabled_people, app.people_changes to service_role;

-- What the page can change about one person, for the record.
create function app._person_state(p_user uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', l10.display_name_known(p_user),
    'roles', (select coalesce(jsonb_agg(ur.role order by ur.role), '[]') from app.user_roles ur where ur.user_id = p_user),
    'meetings', (select coalesce(jsonb_agg(m.key order by m.key), '[]') from l10.meetings m where l10.user_is_listed(p_user, m.key)),
    'emails', (select coalesce(jsonb_agg(a.email order by a.email), '[]') from app.user_email_aliases a where a.user_id = p_user))
$$;
revoke all on function app._person_state(uuid) from public, anon, authenticated, service_role;

create function app._require_hub_admin()
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not app.has_role_for(me, 'hub_admin') then raise exception 'not allowed' using errcode = '42501'; end if;
  return me;
end;
$$;
revoke all on function app._require_hub_admin() from public, anon, authenticated, service_role;

create function public.people_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare me uuid := app._require_hub_admin();
begin
  return jsonb_build_object(
    'me', me,
    'roles', (select coalesce(jsonb_agg(r.role order by r.role), '[]') from app.roles r where r.role not like 'meeting\_%'),
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'role', l10.role_for(m.key)) order by m.name), '[]')
                   from l10.meetings m where not l10.is_archived(m.key)),
    'people', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', u.id,
        'email', lower(u.email),
        'name', l10.display_name_known(u.id),
        'emails', (select coalesce(jsonb_agg(a.email order by a.email), '[]') from app.user_email_aliases a where a.user_id = u.id),
        'disabled', exists (select 1 from app.disabled_people d where d.user_id = u.id) or coalesce(u.banned_until > now(), false),
        'signedIn', u.last_sign_in_at is not null,
        'roles', (select coalesce(jsonb_agg(ur.role order by ur.role), '[]') from app.user_roles ur
                   where ur.user_id = u.id and ur.role not like 'meeting\_%' and (ur.expires_at is null or ur.expires_at > now())),
        -- Every active role as the Hub's sign-in reads it, meeting roles included: a person listed on a meeting without its role cannot sign in to it.
        'held', (select coalesce(jsonb_agg(ur.role order by ur.role), '[]') from app.user_roles ur
                   where ur.user_id = u.id and (ur.expires_at is null or ur.expires_at > now())),
        -- Each meeting that is not archived: "attends" (on its list) or "opens" (its role only).
        'meetings', (select coalesce(jsonb_object_agg(s.key, s.how), '{}') from (
            select m.key, case when l10.user_is_listed(u.id, m.key) then 'attends'
                               when exists (select 1 from app.user_roles ur where ur.user_id = u.id and ur.role = l10.role_for(m.key)
                                              and (ur.expires_at is null or ur.expires_at > now())) then 'opens' end as how
              from l10.meetings m where not l10.is_archived(m.key)) s where s.how is not null))
        order by lower(coalesce(l10.display_name_known(u.id), u.email))), '[]')
      from auth.users u where u.deleted_at is null and u.email is not null));
end;
$$;

-- Everything about one person in one step: all of it is saved, or none. A null argument leaves that part alone.
--   p_roles     every role other than the meeting ones (the full list).
--   p_meetings  only the meetings that change: {"stc-dm": "attends" | "opens" | "none"}.
--   p_emails    the person's other email addresses (the full list), so the three apps know it is one person.
create function public.people_save(p_user uuid, p_name text, p_roles text[], p_meetings jsonb, p_emails text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := app._require_hub_admin();
  was jsonb;
  old_name text;
  new_name text := nullif(btrim(p_name), '');
  k text; how text; listed text;
begin
  -- One change to people at a time, so two admins cannot take the role off each other at once.
  perform pg_advisory_xact_lock(hashtext('app.people'));
  me := app._require_hub_admin();
  if not exists (select 1 from auth.users u where u.id = p_user and u.deleted_at is null) then
    raise exception 'unknown person' using errcode = '22023';
  end if;
  if exists (select 1 from app.disabled_people d where d.user_id = p_user) then
    raise exception 'this account is turned off' using errcode = 'PE001';
  end if;
  was := app._person_state(p_user);

  if p_name is not null then
    if new_name is null or length(new_name) > 80 then raise exception 'a name is needed' using errcode = '22023'; end if;
    old_name := l10.display_name_known(p_user);
    -- A name decides whose meeting list row it is, so two accounts never share one. Checked on every save: a new login
    -- already carries its name when it gets here.
    if exists (select 1 from auth.users u where u.id <> p_user and u.deleted_at is null and l10._user_is_named(u.id, new_name)) then
      raise exception 'someone else has this name' using errcode = 'PE002';
    end if;
    if new_name is distinct from old_name then
      -- The old name still finds them: meeting lists and older notes are written with it.
      if old_name is not null then
        insert into app.person_names (user_id, name, note) values (p_user, old_name, 'Earlier name (People page)') on conflict (name_key) do nothing;
      end if;
      insert into app.profiles (user_id, display_name) values (p_user, new_name)
      on conflict (user_id) do update set display_name = excluded.display_name;
    end if;
  end if;

  if p_roles is not null then
    if exists (select 1 from unnest(p_roles) r where r is null or r like 'meeting\_%' or not exists (select 1 from app.roles a where a.role = r)) then
      raise exception 'unknown role' using errcode = '22023';
    end if;
    if p_user = me and not ('hub_admin' = any (p_roles)) then
      raise exception 'you cannot take away your own admin role' using errcode = 'PE003';
    end if;
    delete from app.user_roles ur where ur.user_id = p_user and ur.role not like 'meeting\_%'
      and (not (ur.role = any (p_roles)) or ur.expires_at <= now());
    insert into app.user_roles (user_id, role, granted_by, note)
    select distinct p_user, r, me, 'People page' from unnest(p_roles) r on conflict (user_id, role) do nothing;
  end if;

  for k, how in select key, value from jsonb_each_text(coalesce(p_meetings, '{}'::jsonb)) loop
    if how is null or how not in ('attends', 'opens', 'none') or l10.is_archived(k) or not exists (select 1 from l10.meetings m where m.key = k) then
      raise exception 'unknown meeting' using errcode = '22023';
    end if;
    perform 1 from l10.meetings where key = k for update;
    if how = 'attends' then
      delete from l10.attendee_removals r where r.meeting_key = k and l10._user_is_named(p_user, r.name);
      if not l10.user_is_listed(p_user, k) then
        listed := l10.display_name_known(p_user);
        if listed is null then raise exception 'a name is needed' using errcode = '22023'; end if;
        insert into l10.meeting_members (meeting_key, name, from_page) values (k, listed, true) on conflict (meeting_key, name) do nothing;
      end if;
    else
      insert into l10.attendee_removals (meeting_key, name, removed_by)
      select k, mm.name, me from l10.meeting_members mm where mm.meeting_key = k and l10._user_is_named(p_user, mm.name)
      on conflict (meeting_key, name) do nothing;
      if exists (select 1 from l10.meeting_members mm where mm.meeting_key = k and l10._user_is_named(p_user, mm.name))
         and not exists (select 1 from l10.meeting_members mm where mm.meeting_key = k
                          and not exists (select 1 from l10.attendee_removals r where r.meeting_key = k and r.name = mm.name)) then
        raise exception 'a meeting needs at least one person' using errcode = 'PE004';
      end if;
    end if;
    if how = 'none' then
      delete from app.user_roles ur where ur.user_id = p_user and ur.role = l10.role_for(k);
      delete from l10.attendee_removed_roles rr where rr.user_id = p_user and rr.meeting_key = k;
    else
      delete from app.user_roles ur where ur.user_id = p_user and ur.role = l10.role_for(k) and ur.expires_at <= now();
      insert into app.user_roles (user_id, role, granted_by, note) values (p_user, l10.role_for(k), me, 'People page') on conflict (user_id, role) do nothing;
    end if;
  end loop;

  if p_emails is not null then
    if cardinality(p_emails) > 5 or exists (select 1 from unnest(p_emails) e where e is null or lower(btrim(e)) !~ '^[^@[:space:]]+@[^@[:space:]]+$') then
      raise exception 'an email address could not be read' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(p_emails) e where
                 exists (select 1 from auth.users u where lower(u.email) = lower(btrim(e)) and u.deleted_at is null)
                 or exists (select 1 from app.user_email_aliases a where a.email = lower(btrim(e)) and a.user_id <> p_user)) then
      raise exception 'this email is on another account' using errcode = 'PE005';
    end if;
    delete from app.user_email_aliases a where a.user_id = p_user and not (a.email = any (select lower(btrim(e)) from unnest(p_emails) e));
    insert into app.user_email_aliases (email, user_id, note)
    select distinct lower(btrim(e)), p_user, 'People page' from unnest(p_emails) e on conflict (email) do nothing;
  end if;

  insert into app.people_changes (actor_id, user_id, what, before, after) values (me, p_user, 'saved', was, app._person_state(p_user));
end;
$$;

-- Turn an account off or back on. Safe to repeat.
create function public.people_set_disabled(p_user uuid, p_disabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare me uuid; was jsonb; gone app.disabled_people;
begin
  perform pg_advisory_xact_lock(hashtext('app.people'));
  me := app._require_hub_admin();
  if p_disabled is null or not exists (select 1 from auth.users u where u.id = p_user and u.deleted_at is null) then
    raise exception 'unknown person' using errcode = '22023';
  end if;
  if p_user = me then raise exception 'you cannot turn off your own account' using errcode = 'PE003'; end if;
  was := app._person_state(p_user);
  if p_disabled then
    if exists (select 1 from app.disabled_people d where d.user_id = p_user) then return; end if;
    insert into app.disabled_people (user_id, disabled_by, roles, meetings) values (p_user, me,
      (select coalesce(jsonb_agg(to_jsonb(ur) - 'user_id'), '[]') from app.user_roles ur where ur.user_id = p_user),
      (select coalesce(jsonb_agg(jsonb_build_object('meeting', mm.meeting_key, 'name', mm.name)), '[]') from l10.meeting_members mm
        where l10._user_is_named(p_user, mm.name)
          and not exists (select 1 from l10.attendee_removals r where r.meeting_key = mm.meeting_key and r.name = mm.name)));
    insert into l10.attendee_removals (meeting_key, name, removed_by)
    select x ->> 'meeting', x ->> 'name', me from app.disabled_people d, jsonb_array_elements(d.meetings) x where d.user_id = p_user
    on conflict (meeting_key, name) do nothing;
    delete from app.user_roles ur where ur.user_id = p_user;
  else
    delete from app.disabled_people d where d.user_id = p_user returning * into gone;
    if gone.user_id is null then return; end if;
    delete from l10.attendee_removals r using jsonb_array_elements(gone.meetings) x where r.meeting_key = x ->> 'meeting' and r.name = x ->> 'name';
    insert into app.user_roles (user_id, role, granted_at, granted_by, expires_at, note)
    select p_user, x.role, x.granted_at, (select u.id from auth.users u where u.id = x.granted_by), x.expires_at, x.note
      from jsonb_to_recordset(gone.roles) as x(role text, granted_at timestamptz, granted_by uuid, expires_at timestamptz, note text)
     where exists (select 1 from app.roles r where r.role = x.role)
    on conflict (user_id, role) do nothing;
  end if;
  insert into app.people_changes (actor_id, user_id, what, before, after)
  values (me, p_user, case when p_disabled then 'disabled' else 'enabled' end, was, app._person_state(p_user));
end;
$$;

-- Checks the admin and writes the record before the server sets a temporary password. The password itself never comes here.
create function public.people_note_password(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare me uuid := app._require_hub_admin();
begin
  if not exists (select 1 from auth.users u where u.id = p_user and u.deleted_at is null) then raise exception 'unknown person' using errcode = '22023'; end if;
  if exists (select 1 from app.disabled_people d where d.user_id = p_user) then raise exception 'this account is turned off' using errcode = 'PE001'; end if;
  insert into app.people_changes (actor_id, user_id, what) values (me, p_user, 'password');
end;
$$;

-- The people put on a meeting from the page, for the lists the app shows: the meetings this person may open.
create function public.l10_attendee_additions()
returns table (meeting_key text, name text)
language sql stable security definer set search_path = ''
as $$
  select mm.meeting_key, mm.name from l10.meeting_members mm
  where mm.from_page and app.has_role_for((select auth.uid()), l10.role_for(mm.meeting_key)) order by 1, 2
$$;
create function public.l10_partner_attendee_additions(p_partner text, p_email text)
returns table (meeting_key text, name text)
language sql stable security definer set search_path = ''
as $$
  select mm.meeting_key, mm.name from l10.meeting_members mm
  where mm.from_page
    and (exists (select 1 from l10.partner_meetings pm where pm.partner_id = p_partner and pm.meeting_key = mm.meeting_key)
         or exists (select 1 from l10.partner_calendar_meetings pc where pc.partner_id = p_partner and pc.meeting_key = mm.meeting_key))
    and app.has_role_for(l10._partner_user(p_email), l10.role_for(mm.meeting_key)) order by 1, 2
$$;

revoke all on function public.people_list(), public.people_save(uuid, text, text[], jsonb, text[]), public.people_set_disabled(uuid, boolean),
  public.people_note_password(uuid), public.l10_attendee_additions(), public.l10_partner_attendee_additions(text, text) from public, anon, authenticated;
grant execute on function public.people_list(), public.people_save(uuid, text, text[], jsonb, text[]), public.people_set_disabled(uuid, boolean),
  public.people_note_password(uuid), public.l10_attendee_additions() to authenticated;
grant execute on function public.l10_partner_attendee_additions(text, text) to service_role;
