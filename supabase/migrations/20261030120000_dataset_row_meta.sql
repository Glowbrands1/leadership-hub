-- Phase 2a: expose each row's version/origin/updated_by/updated_at to the page.
-- salon.build_dataset() keeps returning exactly the keys it returned before, in the
-- same order and shape, and gains one more key at the end:
--   meta: { <table>: { <row key>: { version, origin, updated_by, updated_at } } }
-- Row key = the row's uuid id, except salons (code), leases (salon code),
-- equipment_models (model key) and discrepancies (their text id), which are keyed by
-- the natural key the page already uses. The page ignores meta until the edit UI reads
-- it; the edit RPCs take the version from here as p_expected_version.
-- Forward-only: the previous build_dataset becomes the private core and is wrapped.

create function salon.row_meta(p_version integer, p_origin text, p_updated_by uuid, p_updated_at timestamptz)
returns json
language sql
immutable
set search_path = ''
as $$
  select json_build_object('version', p_version, 'origin', p_origin, 'updated_by', p_updated_by, 'updated_at', p_updated_at);
$$;

revoke all on function salon.row_meta(integer, text, uuid, timestamptz) from public, anon;
grant execute on function salon.row_meta(integer, text, uuid, timestamptz) to authenticated, service_role;

alter function salon.build_dataset() rename to build_dataset_core;
-- build_dataset() runs with the caller's rights (RLS applies), so the core keeps the
-- grants build_dataset() had: signed-in users and the service role, never anon.
revoke all on function salon.build_dataset_core() from public, anon;
grant execute on function salon.build_dataset_core() to authenticated, service_role;

create function salon.build_dataset()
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
  ) as k (key, value, ord);
$$;

revoke all on function salon.build_dataset() from public, anon;
grant execute on function salon.build_dataset() to authenticated, service_role;

-- Hygiene: the trigger functions were executable by PUBLIC. They only ever run as
-- triggers (which does not need the grant), so close them to everyone.
revoke execute on function salon.audit(), salon.stamp_snapshot() from public, anon, authenticated;
