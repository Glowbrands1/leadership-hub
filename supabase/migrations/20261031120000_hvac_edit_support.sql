-- Phase 2b (HVAC editing): what the page needs to edit a unit and say who edited it.
--  1. ids: the dataset's rows carry no uuid (they must stay as imported), so the edit UI
--     needs to know which row each list entry is. salon.build_dataset() gains one more
--     trailing key, ids: { hvac_units: { <salon code>: [uuid, ...] } }, in the same order
--     as SALONS[code].hvac. Later slices add the other row types the same way.
--  2. app.profiles + public.hub_display_names(): display names for 'Last edited by'.
--     Names only: never an email, and auth.users is not exposed.
-- Forward-only; replaces only salon.build_dataset() (same signature and grants).

create or replace function salon.build_dataset()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  -- json_each keeps each value's text and the keys' order, so the existing part is
  -- byte-for-byte what the core produced (apart from the separators).
  select json_object_agg(k.key, k.value order by k.ord)
  from (
    select c.key, c.value, c.ord from json_each(salon.build_dataset_core()) with ordinality as c (key, value, ord)
    union all
    select 'meta', json_build_object(
      'salons', coalesce((select json_object_agg(t.code, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.salons t), '{}'::json),
      'rooms', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.rooms t), '{}'::json),
      'room_equipment', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.room_equipment t), '{}'::json),
      'hvac_units', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.hvac_units t), '{}'::json),
      'removed_beds', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.removed_beds t), '{}'::json),
      'fixtures', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.fixtures t), '{}'::json),
      'doors', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.doors t), '{}'::json),
      'legend_items', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.legend_items t), '{}'::json),
      'leases', coalesce((select json_object_agg(t.salon_code, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.leases t), '{}'::json),
      'lease_documents', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.lease_documents t), '{}'::json),
      'lease_actions', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.lease_actions t), '{}'::json),
      'billbacks', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.billbacks t), '{}'::json),
      'equipment_models', coalesce((select json_object_agg(t.model_key, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.equipment_models t), '{}'::json),
      'discrepancies', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.discrepancies t), '{}'::json),
      'manual_gap_notes', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.manual_gap_notes t), '{}'::json)
    ), 1000000
    union all
    select 'ids', json_build_object(
      'hvac_units', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select u.salon_code, json_agg(u.id order by u.sort) as ids from salon.hvac_units u group by u.salon_code) x
      ), '{}'::json)
    ), 1000001
  ) as k (key, value, ord);
$$;

revoke all on function salon.build_dataset() from public, anon;
grant execute on function salon.build_dataset() to authenticated, service_role;

-- Display names for 'Last edited by'. Admins insert rows with SQL for now.
create table app.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) > 0 and length(display_name) <= 80)
);

alter table app.profiles enable row level security;
revoke all on app.profiles from public, anon, authenticated;
grant select on app.profiles to authenticated;
grant all on app.profiles to service_role;
create policy "salon viewers can read display names" on app.profiles
  for select to authenticated using ((select app.has_role('salon_viewer')));

-- { user_id: display_name } for everyone who has a profile. Runs with the caller's
-- rights, so the policy above is the gate; the explicit check gives a clear error.
create function public.hub_display_names()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon Details' using errcode = '42501';
  end if;
  return coalesce((select json_object_agg(p.user_id, p.display_name) from app.profiles p), '{}'::json);
end;
$$;

revoke all on function public.hub_display_names() from public, anon;
grant execute on function public.hub_display_names() to authenticated;
