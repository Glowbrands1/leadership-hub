-- DRAFT, not applied to any project. Hub admins can delete (and restore) a meeting recap.
--
-- Recaps are the meetings' permanent record, so deleting is a soft delete: the row stays, marked
-- deleted_at / deleted_by, and is hidden everywhere recaps are read (l10_list_recaps and the row-level
-- read policy). Every delete and restore is written to l10.meeting_recap_audit (append-only).
--
-- Who: only hub admins (app.has_role('hub_admin')), checked here in the database; anyone else gets 42501,
-- including members of the meeting. No role grants change.
--
-- (meeting_key, session_id) stays unique, so a deleted session cannot be ended into a second recap:
-- l10_end_meeting and the auto-save return created = false for it and leave it deleted. Only
-- l10_restore_recap brings a recap back.
--
-- The meeting document is not touched: issues solved in that session keep their session id, so they stay
-- solved and never reappear in a later recap.

alter table l10.meeting_recaps
  add column deleted_at timestamptz,
  add column deleted_by uuid;

create table l10.meeting_recap_audit (
  id          bigint generated always as identity primary key,
  recap_id    uuid not null references l10.meeting_recaps (id),
  meeting_key text not null references l10.meetings (key),
  action      text not null check (action in ('deleted', 'restored')),
  -- Plain uuid, not a foreign key: the audit is append-only (see the history table in 20261115120000).
  actor       uuid,
  at          timestamptz not null default now()
);
alter table l10.meeting_recap_audit enable row level security;
revoke all on l10.meeting_recap_audit from public, anon, authenticated;
grant select on l10.meeting_recap_audit to authenticated;
grant all on l10.meeting_recap_audit to service_role;
create policy "hub admins read the recap audit" on l10.meeting_recap_audit
  for select to authenticated using ((select app.has_role('hub_admin')));
create trigger recap_audit_no_update_delete before update or delete on l10.meeting_recap_audit
  for each row execute function l10.history_append_only();
create trigger recap_audit_no_truncate before truncate on l10.meeting_recap_audit
  for each statement execute function l10.history_append_only();
revoke update, delete, truncate on l10.meeting_recap_audit from service_role;

-- Deleted recaps are hidden from direct reads too.
drop policy "read your meeting recaps" on l10.meeting_recaps;
create policy "read your meeting recaps" on l10.meeting_recaps
  for select to authenticated using (deleted_at is null and (select app.has_role(l10.role_for(meeting_key))));

create or replace function public.l10_list_recaps(p_meeting_key text default null, p_limit integer default 50)
returns setof l10.meeting_recaps
language sql stable security invoker set search_path = ''
as $$
  select * from l10.meeting_recaps
  where deleted_at is null and (p_meeting_key is null or meeting_key = p_meeting_key)
  order by held_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

-- { deleted: true } (or { deleted: true, already: true } when it was deleted before; nothing is written then).
--   42501 not a hub admin
--   22023 no recap with that id
create function public.l10_delete_recap(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  rec l10.meeting_recaps;
begin
  if not app.has_role('hub_admin') then
    raise exception 'only hub admins can delete recaps' using errcode = '42501';
  end if;
  select * into rec from l10.meeting_recaps where id = p_id for update;
  if not found then
    raise exception 'no recap with that id' using errcode = '22023';
  end if;
  if rec.deleted_at is not null then
    return jsonb_build_object('deleted', true, 'already', true, 'id', rec.id);
  end if;
  update l10.meeting_recaps set deleted_at = now(), deleted_by = (select auth.uid()) where id = p_id;
  insert into l10.meeting_recap_audit (recap_id, meeting_key, action, actor) values (rec.id, rec.meeting_key, 'deleted', (select auth.uid()));
  return jsonb_build_object('deleted', true, 'id', rec.id);
end;
$$;

-- The reverse: { restored: true } (or { restored: true, already: true } when it was not deleted).
create function public.l10_restore_recap(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  rec l10.meeting_recaps;
begin
  if not app.has_role('hub_admin') then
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
  insert into l10.meeting_recap_audit (recap_id, meeting_key, action, actor) values (rec.id, rec.meeting_key, 'restored', (select auth.uid()));
  return jsonb_build_object('restored', true, 'id', rec.id);
end;
$$;

revoke all on function public.l10_delete_recap(uuid), public.l10_restore_recap(uuid) from public, anon;
grant execute on function public.l10_delete_recap(uuid), public.l10_restore_recap(uuid) to authenticated;
