-- Company Brain connector links (/admin/brain). NOT APPLIED until Pau says so.
--
-- app.brain_links says who has a personal Company Brain link: the brain's key ID and whether it is active or revoked.
-- The key itself (the secret part of the link) is never sent to this database.
-- Only hub admins and the Leadership L10 (the same people as the org chart) read or write it, by row level security.
--
-- Changes nothing else: no existing table, function, role or row.
-- Rollback: drop the three public functions, app.brain_links and app.can_manage_brain(). Active keys keep working in the
-- brain, so revoke them first.

create function app.can_manage_brain()
returns boolean language sql stable security invoker set search_path = ''
as $$ select app.has_role('hub_admin') or app.has_role('meeting_leadership') $$;
revoke all on function app.can_manage_brain() from public, anon;
grant execute on function app.can_manage_brain() to authenticated;

create table app.brain_links (
  id           uuid        primary key default gen_random_uuid(),
  -- Null once the Hub account is deleted: the row stays, so its key can still be revoked.
  user_id      uuid        references auth.users (id) on delete set null,
  person_name  text        not null check (length(btrim(person_name)) between 1 and 200),
  brain_key_id text        not null unique check (length(brain_key_id) between 1 and 200),
  status       text        not null default 'active' check (status in ('active', 'revoked')),
  created_by   uuid        default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  revoked_by   uuid        references auth.users (id) on delete set null,
  revoked_at   timestamptz
);
-- One live link per person, even when two admins press Create at once.
create unique index brain_links_one_active_idx on app.brain_links (user_id) where status = 'active';

alter table app.brain_links enable row level security;
revoke all on app.brain_links from public, anon, authenticated;
grant select on app.brain_links to authenticated;
grant insert (user_id, person_name, brain_key_id) on app.brain_links to authenticated;
grant update (status, revoked_by, revoked_at) on app.brain_links to authenticated;
grant all on app.brain_links to service_role;

create policy "admins and leadership read brain links" on app.brain_links
  for select to authenticated using ((select app.can_manage_brain()));
create policy "admins and leadership add brain links" on app.brain_links
  for insert to authenticated with check ((select app.can_manage_brain()) and created_by = (select auth.uid()));
create policy "admins and leadership revoke brain links" on app.brain_links
  for update to authenticated using ((select app.can_manage_brain())) with check ((select app.can_manage_brain()));

-- Everyone with a Hub account, the L10 rooms whose member list they are on (with the name exactly as written there), and
-- their latest link; then live links whose account is gone. Definer, because accounts and member lists have no policy.
-- "disabled": banned, deleted, or no active role left (the Woven sync removes a disabled person's roles).
create function public.hub_brain_people()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.can_manage_brain() then raise exception 'not allowed' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(p.person order by lower(p.person ->> 'name')), '[]'::jsonb) from (
      select jsonb_build_object(
        'user_id', u.id,
        'name', coalesce(l10.display_name_known(u.id), u.email, 'Unnamed account'),
        'roles', to_jsonb(r.roles),
        'rooms', coalesce((
          select jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'member', mm.name) order by m.name, mm.name)
          from l10.meeting_members mm join l10.meetings m on m.key = mm.meeting_key
          where l10._user_is_named(u.id, mm.name)
            and not l10.is_archived(m.key)
            and not exists (select 1 from l10.attendee_removals ar where ar.meeting_key = mm.meeting_key and ar.name = mm.name)), '[]'::jsonb),
        'disabled', u.deleted_at is not null or coalesce(u.banned_until > now(), false) or cardinality(r.roles) = 0,
        'link', (
          select jsonb_build_object('key_id', b.brain_key_id, 'status', b.status, 'created_at', b.created_at)
          from app.brain_links b where b.user_id = u.id order by (b.status = 'active') desc, b.created_at desc limit 1)
      ) as person
      from auth.users u
      cross join lateral (
        select coalesce(array_agg(ur.role order by ur.role), '{}'::text[]) as roles from app.user_roles ur
        where ur.user_id = u.id and (ur.expires_at is null or ur.expires_at > now())) r
      union all
      select jsonb_build_object('user_id', null, 'name', b.person_name, 'roles', '[]'::jsonb, 'rooms', '[]'::jsonb, 'disabled', true,
        'link', jsonb_build_object('key_id', b.brain_key_id, 'status', b.status, 'created_at', b.created_at))
      from app.brain_links b where b.user_id is null and b.status = 'active'
    ) p);
end;
$$;

-- The two writes run as the caller, so the policies above decide.
create function public.hub_brain_link_add(p_user uuid, p_name text, p_key_id text)
returns void language sql security invoker set search_path = ''
as $$ insert into app.brain_links (user_id, person_name, brain_key_id) values (p_user, p_name, p_key_id) $$;

create function public.hub_brain_link_revoked(p_key_id text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
begin
  update app.brain_links set status = 'revoked', revoked_by = (select auth.uid()), revoked_at = now()
   where brain_key_id = p_key_id and status = 'active';
  return found;
end;
$$;

revoke all on function public.hub_brain_people(), public.hub_brain_link_add(uuid, text, text), public.hub_brain_link_revoked(text) from public, anon;
grant execute on function public.hub_brain_people(), public.hub_brain_link_add(uuid, text, text), public.hub_brain_link_revoked(text) to authenticated;
