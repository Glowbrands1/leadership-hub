-- DRAFT, not applied to any project. Who can be picked with @ in a meeting (phase 3).
--
-- public.l10_meeting_people(meeting) lists the people who can OPEN that meeting (members with the meeting's role,
-- and hub_admin who open every meeting) with a name to show. Only someone who can open the meeting may ask
-- (42501 otherwise, 22023 for an unknown meeting), so the list never reveals who sits in other meetings.
-- People with no known name are left out (nobody can pick a blank). Emails are never returned.
--
-- Name order of preference: app.profiles.display_name, the sign-in full_name, then an approved app.person_names row.

create or replace function l10.display_name_known(p_user uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare n text;
begin
  if to_regclass('app.profiles') is not null then
    execute 'select display_name from app.profiles where user_id = $1' into n using p_user;
  end if;
  if n is null or btrim(n) = '' then
    begin
      execute $q$select nullif(btrim(raw_user_meta_data ->> 'full_name'), '') from auth.users where id = $1$q$ into n using p_user;
    exception when undefined_column then
      n := null;  -- the local test stub has no user metadata
    end;
  end if;
  if n is null or btrim(n) = '' then
    select pn.name into n from app.person_names pn where pn.user_id = p_user order by pn.name limit 1;
  end if;
  return nullif(left(btrim(n), 80), '');
end;
$$;

create or replace function l10.display_name_of(p_user uuid)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce(l10.display_name_known(p_user), 'Someone') $$;

create function public.l10_meeting_people(p_meeting_key text)
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  return query
    select p.uid, p.nm
    from (select distinct ur.user_id as uid from app.user_roles ur
          where ur.role in (l10.role_for(p_meeting_key), 'hub_admin')
            and (ur.expires_at is null or ur.expires_at > now())) u
    cross join lateral (select u.uid, l10.display_name_known(u.uid) as nm) p
    where p.nm is not null
    order by p.nm, p.uid;
end;
$$;

revoke all on function l10.display_name_known(uuid) from public, anon, authenticated;
revoke all on function public.l10_meeting_people(text) from public, anon;
grant execute on function public.l10_meeting_people(text) to authenticated;
