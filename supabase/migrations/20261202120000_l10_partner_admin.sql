-- DRAFT, not applied to any project. Admin actions from a partner app (Ask Sunny's DM L10 tab), with the Hub's rules.
--
-- 1. whoami also says whether the person's Hub account is a hub admin, so the partner app shows the Hub's admin-only
--    controls (Restore a version, Delete a recap) to the same people. Display only: every admin action checks again.
-- 2. One body for recap delete / restore: public.l10_delete_recap / l10_restore_recap move into internal
--    l10._delete_recap_as / _restore_recap_as(user, id) (no grants); the public functions keep their signatures and
--    pass auth.uid(). public.l10_partner_delete_recap / _restore_recap pass the Hub user found by email, only for a
--    recap of a meeting on that partner's allowlist; the hub_admin check inside is the Hub's own.
-- Restoring a version needs no database change: as in the Hub (src/app/meetings/history-actions.ts) it is an admin
-- check plus a normal version-checked save of the old document, so it always adds a NEW version.

create or replace function public.l10_partner_whoami(p_partner text, p_email text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  uid uuid := l10._partner_user(p_email);
begin
  if uid is null then
    return jsonb_build_object('user_id', null, 'name', null, 'is_hub_admin', false, 'meetings', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'user_id', uid,
    'name', l10.display_name_known(uid),
    'is_hub_admin', app.has_role_for(uid, 'hub_admin'),
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name, 'team', m.team, 'cadence', m.cadence,
                                          'description', m.description) order by m.key)
      from l10.meetings m
      join l10.partner_meetings pm on pm.meeting_key = m.key and pm.partner_id = p_partner
      where app.has_role_for(uid, l10.role_for(m.key))), '[]'::jsonb));
end;
$$;

create function l10._delete_recap_as(p_user uuid, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  rec l10.meeting_recaps;
begin
  if not app.has_role_for(p_user, 'hub_admin') then
    raise exception 'only hub admins can delete recaps' using errcode = '42501';
  end if;
  select * into rec from l10.meeting_recaps where id = p_id for update;
  if not found then
    raise exception 'no recap with that id' using errcode = '22023';
  end if;
  if rec.deleted_at is not null then
    return jsonb_build_object('deleted', true, 'already', true, 'id', rec.id);
  end if;
  update l10.meeting_recaps set deleted_at = now(), deleted_by = p_user where id = p_id;
  insert into l10.meeting_recap_audit (recap_id, meeting_key, action, actor) values (rec.id, rec.meeting_key, 'deleted', p_user);
  return jsonb_build_object('deleted', true, 'id', rec.id);
end;
$$;

create function l10._restore_recap_as(p_user uuid, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  rec l10.meeting_recaps;
begin
  if not app.has_role_for(p_user, 'hub_admin') then
    raise exception 'only hub admins can restore recaps' using errcode = '42501';
  end if;
  select * into rec from l10.meeting_recaps where id = p_id for update;
  if not found then
    raise exception 'no recap with that id' using errcode = '22023';
  end if;
  if rec.deleted_at is null then
    return jsonb_build_object('restored', true, 'already', true, 'id', rec.id);
  end if;
  update l10.meeting_recaps set deleted_at = null, deleted_by = null where id = p_id;
  insert into l10.meeting_recap_audit (recap_id, meeting_key, action, actor) values (rec.id, rec.meeting_key, 'restored', p_user);
  return jsonb_build_object('restored', true, 'id', rec.id);
end;
$$;

revoke all on function l10._delete_recap_as(uuid, uuid), l10._restore_recap_as(uuid, uuid)
  from public, anon, authenticated, service_role;

create or replace function public.l10_delete_recap(p_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._delete_recap_as((select auth.uid()), p_id) $$;

create or replace function public.l10_restore_recap(p_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._restore_recap_as((select auth.uid()), p_id) $$;

-- The acting user for a recap of an allowlisted meeting (42501 otherwise, as for any partner refusal).
create function l10._partner_user_for_recap(p_partner text, p_email text, p_id uuid)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  k text;
begin
  select r.meeting_key into k from l10.meeting_recaps r where r.id = p_id;
  if k is null then
    raise exception 'no recap with that id' using errcode = '22023';
  end if;
  return l10._partner_user_for(p_partner, p_email, k);
end;
$$;
revoke all on function l10._partner_user_for_recap(text, text, uuid) from public, anon, authenticated, service_role;

create function public.l10_partner_delete_recap(p_partner text, p_email text, p_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._delete_recap_as(l10._partner_user_for_recap(p_partner, p_email, p_id), p_id) $$;

create function public.l10_partner_restore_recap(p_partner text, p_email text, p_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._restore_recap_as(l10._partner_user_for_recap(p_partner, p_email, p_id), p_id) $$;

revoke all on function public.l10_partner_delete_recap(text, text, uuid), public.l10_partner_restore_recap(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.l10_partner_delete_recap(text, text, uuid), public.l10_partner_restore_recap(text, text, uuid)
  to service_role;
