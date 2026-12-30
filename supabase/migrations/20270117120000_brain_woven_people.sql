-- New directors and managers on the Company Brain page (/admin/brain) without a Hub account. Applied 30 Dec 2026 (Pau).
--
-- Twice a day the Woven status sync sends the Ask Sunny and Ask Bubbles account lists to l10.woven_account_status. Anyone
-- on them who is linked to Woven, still employed and has no Hub account is now listed too, so they can get a link.
-- Nobody gets a Hub account, a role or a link from this.
--
--  1. l10.woven_account_status.app_role: their job in that app. The sync already sent it; hub_woven_status_receive() dropped it.
--  2. app.brain_links.woven_email: whose link it is while they have no account. Once they have one, the link shows on it.
--  3. hub_brain_people() lists them; hub_brain_link_add_woven() records their link.
--
-- Rollback: put back both replaced functions, drop hub_brain_link_add_woven() and the two columns.

alter table l10.woven_account_status add column app_role text;

-- Unchanged but for app_role.
create or replace function public.hub_woven_status_receive(p_source text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare n int;
begin
  if p_source not in ('ask_sunny','ask_bubbles') then
    return jsonb_build_object('ok', false, 'error', 'unknown source');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 5 then
    return jsonb_build_object('ok', false, 'error', 'account list missing or too short; snapshot left unchanged');
  end if;
  delete from l10.woven_account_status where source = p_source;
  insert into l10.woven_account_status (source, email, display_name, app_status, woven_linked, woven_status, app_role)
  select p_source, lower(btrim(r->>'email')), r->>'display_name', r->>'status',
         coalesce((r->>'woven_linked')::boolean, false), r->>'woven_status', r->>'role'
  from jsonb_array_elements(p_rows) r
  where coalesce(btrim(r->>'email'), '') <> ''
  on conflict (source, email) do update set display_name = excluded.display_name, app_status = excluded.app_status,
    woven_linked = excluded.woven_linked, woven_status = excluded.woven_status, app_role = excluded.app_role, refreshed_at = now();
  get diagnostics n = row_count;
  insert into l10.woven_status_refresh (source, refreshed_at, row_count) values (p_source, now(), n)
  on conflict (source) do update set refreshed_at = now(), row_count = n;
  return jsonb_build_object('ok', true, 'source', p_source, 'rows', n, 'result', l10.apply_woven_disabled_removals(false));
end;
$$;

alter table app.brain_links add column woven_email text check (woven_email = lower(btrim(woven_email)));
create unique index brain_links_one_active_woven_idx on app.brain_links (woven_email) where status = 'active';

-- Store leaders on the synced lists with no Hub account. An email is never sent to the page: woven_id stands in for it.
-- Left out: the apps' own admins and test accounts (not linked to Woven, or without a full name), and anyone who has a
-- Hub account under another email.
create function app.brain_woven_people()
returns table (woven_id text, email text, name text, app_role text, company text)
language sql stable security definer set search_path = ''
as $$
  select md5(s.email), s.email, min(btrim(s.display_name)), min(s.app_role),
         case when count(distinct s.source) > 1 then 'both' when min(s.source) = 'ask_sunny' then 'stc' else 'bcs' end
  from l10.woven_account_status s
  where s.app_status in ('active', 'invited') and s.woven_linked
    and coalesce(s.app_role, '') <> 'admin'
    and btrim(s.display_name) ~ '\s'
    and not exists (select 1 from l10.woven_users_for_email(s.email))
    and not exists (select 1 from app.user_roles r where (r.expires_at is null or r.expires_at > now()) and l10._user_is_named(r.user_id, btrim(s.display_name)))
  group by s.email
$$;
revoke all on function app.brain_woven_people() from public, anon, authenticated;

-- As in 20270112120000, plus the people above. Their links follow them to the Hub account they get later.
create or replace function public.hub_brain_people()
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
          from app.brain_links b 
          where b.user_id = u.id or (b.user_id is null and b.woven_email is not null and u.id in (select w.user_id from l10.woven_users_for_email(b.woven_email) w))
          order by (b.status = 'active') desc, b.created_at desc limit 1)
      ) as person
      from auth.users u
      cross join lateral (
        select coalesce(array_agg(ur.role order by ur.role), '{}'::text[]) as roles from app.user_roles ur
        where ur.user_id = u.id and (ur.expires_at is null or ur.expires_at > now())) r
      union all
      select jsonb_build_object('user_id', null, 'woven_id', w.woven_id, 'name', w.name, 'roles', '[]'::jsonb, 'rooms', '[]'::jsonb,
        'disabled', false, 'app_role', w.app_role, 'company', w.company,
        'link', (
          select jsonb_build_object('key_id', b.brain_key_id, 'status', b.status, 'created_at', b.created_at)
          from app.brain_links b where b.user_id is null and b.woven_email = w.email order by (b.status = 'active') desc, b.created_at desc limit 1))
      from app.brain_woven_people() w
      union all
      -- Live links of people who are on neither list any more: account deleted, or gone from Woven.
      select jsonb_build_object('user_id', null, 'name', b.person_name, 'roles', '[]'::jsonb, 'rooms', '[]'::jsonb, 'disabled', true,
        'link', jsonb_build_object('key_id', b.brain_key_id, 'status', b.status, 'created_at', b.created_at))
      from app.brain_links b where b.user_id is null and b.status = 'active'
        and (b.woven_email is null or not (exists (select 1 from l10.woven_users_for_email(b.woven_email))
          or exists (select 1 from app.brain_woven_people() w where w.email = b.woven_email)))
    ) p);
end;
$$;

-- Definer, because only the database knows the email behind woven_id. Same people as every other function here.
create function public.hub_brain_link_add_woven(p_woven_id text, p_name text, p_key_id text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not app.can_manage_brain() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into app.brain_links (person_name, brain_key_id, woven_email)
  select p_name, p_key_id, w.email from app.brain_woven_people() w where w.woven_id = p_woven_id;
  if not found then raise exception 'that person is not on the list any more' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.hub_brain_link_add_woven(text, text, text) from public, anon;
grant execute on function public.hub_brain_link_add_woven(text, text, text) to authenticated;
