-- Phase 2 / Safety & Systems: fixtures, doors and legend items can be added, edited, removed and
-- restored, with history. Forward-only; copies the HVAC/bed pattern (security definer, salon_editor
-- check, expected version, per-field 22023 messages, SL409/SL404, audited, reply {id, version,
-- updated_at}, origin 'manual' on adds). Positions are never reused by a new row, so a removed row
-- can always come back to its place.
--
-- salons.fix_counts (what the Safety cards read) is kept consistent by delta whenever a fixture is
-- added, removed, restored or changes key; its key order is preserved and a key whose count reaches 0
-- is dropped. Numeric geometry has sanity limits (x,y -1000 to 5000 (doors and markers can sit just outside the plan); w,h 1 to 5000; at most 3 decimals).

-- 1. Shared helpers --------------------------------------------------------------------------------
create function salon._check_number(k text, v jsonb, lo numeric, hi numeric)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < lo or (v #>> '{}')::numeric > hi then
    raise exception '% must be a number between % and %', k, lo::text, hi::text using errcode = '22023';
  end if;
  if scale((v #>> '{}')::numeric) > 3 then
    raise exception '% can have at most 3 decimals', k using errcode = '22023';
  end if;
end;
$$;
revoke all on function salon._check_number(text, jsonb, numeric, numeric) from public, anon, authenticated;

-- A short text: a string, trimmed length within the limit, no control characters, optionally non-blank.
create function salon._check_text(k text, v jsonb, p_max integer, p_required boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text;
begin
  -- A stored NULL comes back as JSON null (restore / revert); only fields that may be blank accept it.
  if jsonb_typeof(v) = 'null' and not p_required then
    return;
  end if;
  if jsonb_typeof(v) <> 'string' then
    raise exception '% must be text', k using errcode = '22023';
  end if;
  t := btrim(v #>> '{}');
  if length(t) > p_max then
    raise exception '% is too long (at most % characters)', k, p_max using errcode = '22023';
  end if;
  if t ~ '[[:cntrl:]]' then
    raise exception '% cannot contain line breaks or control characters', k using errcode = '22023';
  end if;
  if p_required and t = '' then
    raise exception '% cannot be blank', k using errcode = '22023';
  end if;
end;
$$;
revoke all on function salon._check_text(text, jsonb, integer, boolean) from public, anon, authenticated;

-- fix_counts with one key moved by delta, keeping the key order; a key at 0 is dropped.
create function salon._bump_fix_count(p_counts json, p_key text, p_delta integer)
returns json
language sql
immutable
set search_path = ''
as $$
  select coalesce(json_object_agg(e.key, e.value order by e.ord), '{}'::json)
  from (
    select c.key, case when c.key = p_key then to_json((c.value::text)::integer + p_delta) else c.value end as value, c.ord
    from json_each(coalesce(p_counts, '{}'::json)) with ordinality as c (key, value, ord)
    where not (c.key = p_key and (c.value::text)::integer + p_delta <= 0)
    union all
    select p_key, to_json(p_delta), 1000000
    where p_delta > 0 and not exists (select 1 from json_each(coalesce(p_counts, '{}'::json)) c where c.key = p_key)
  ) e;
$$;
revoke all on function salon._bump_fix_count(json, text, integer) from public, anon, authenticated;

-- A new row's position: after every position ever used at this salon (live or removed).
create function salon._next_sort(p_table text, p_salon text)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  live integer;
  gone integer;
begin
  execute format('select coalesce(max(sort), 0) from salon.%I where salon_code = $1', p_table) into live using p_salon;
  select coalesce(max((a.before ->> 'sort')::integer), 0) into gone
    from app.audit_log a where a.table_name = p_table and a.action = 'delete' and a.before ->> 'salon_code' = p_salon;
  return greatest(live, gone) + 1;
end;
$$;
revoke all on function salon._next_sort(text, text) from public, anon, authenticated;

-- 2. Fixtures -------------------------------------------------------------------------------------------
create function salon._check_fixture_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k = 'fixture_key' then
    perform salon._check_text(k, v, 6, true);
    if btrim(v #>> '{}') !~ '^[A-Za-z0-9/]+$' then
      raise exception 'fixture_key must be letters or digits, like EX, F or mw' using errcode = '22023';
    end if;
  elsif k = 'what' then
    perform salon._check_text(k, v, 60, true);
  elsif k in ('x', 'y') then
    perform salon._check_number(k, v, -1000, 5000);
  elsif k = 'inside' then
    if jsonb_typeof(v) <> 'boolean' then
      raise exception 'inside must be true or false' using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_fixture_value(text, jsonb) from public, anon, authenticated;

create function public.salon_update_fixture(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['fixture_key', 'what', 'x', 'y', 'inside'];
  k text;
  v jsonb;
  old_key text;
  sc text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_changes) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
    perform salon._check_fixture_value(k, v);
  end loop;

  select fixture_key, salon_code into old_key, sc from salon.fixtures where id = p_id;
  update salon.fixtures f set
    fixture_key = case when p_changes ? 'fixture_key' then btrim(p_changes ->> 'fixture_key') else f.fixture_key end,
    what        = case when p_changes ? 'what' then btrim(p_changes ->> 'what') else f.what end,
    x           = case when p_changes ? 'x' then (p_changes ->> 'x')::numeric else f.x end,
    y           = case when p_changes ? 'y' then (p_changes ->> 'y')::numeric else f.y end,
    inside      = case when p_changes ? 'inside' then (p_changes ->> 'inside')::boolean else f.inside end,
    version     = f.version + 1,
    origin      = 'manual',
    updated_by  = (select auth.uid()),
    updated_at  = now()
  where f.id = p_id and f.version = p_expected_version
  returning f.id, f.version, f.updated_at into res;

  if not found then
    if exists (select 1 from salon.fixtures where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That fixture no longer exists' using errcode = 'SL404';
  end if;
  if p_changes ? 'fixture_key' and btrim(p_changes ->> 'fixture_key') <> old_key then
    update salon.salons set fix_counts = salon._bump_fix_count(salon._bump_fix_count(fix_counts, old_key, -1), btrim(p_changes ->> 'fixture_key'), 1) where code = sc;
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_fixture(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_fixture(uuid, integer, jsonb) to authenticated;

create function public.salon_add_fixture(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['fixture_key', 'what', 'x', 'y', 'inside'];
  k text;
  v jsonb;
  what_ text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'fixture_key cannot be blank' using errcode = '22023';
  end if;
  for k in select unnest(array['fixture_key', 'x', 'y']) loop
    if not (p_values ? k) then
      raise exception '% is required', k using errcode = '22023';
    end if;
  end loop;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new fixture', k using errcode = '22023';
    end if;
    perform salon._check_fixture_value(k, v);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:fixtures:' || p_code));
  what_ := coalesce(nullif(btrim(p_values ->> 'what'), ''),
                    (select c.what from salon.fixture_codes c where c.fixture_key = btrim(p_values ->> 'fixture_key') and c.what is not null order by c.source_code limit 1),
                    btrim(p_values ->> 'fixture_key'));
  insert into salon.fixtures (salon_code, sort, fixture_key, what, x, y, inside, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('fixtures', p_code), btrim(p_values ->> 'fixture_key'), what_, (p_values ->> 'x')::numeric, (p_values ->> 'y')::numeric,
          coalesce((p_values ->> 'inside')::boolean, true), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  update salon.salons set fix_counts = salon._bump_fix_count(fix_counts, btrim(p_values ->> 'fixture_key'), 1) where code = p_code;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_fixture(text, jsonb) from public, anon;
grant execute on function public.salon_add_fixture(text, jsonb) to authenticated;

create function public.salon_remove_fixture(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  delete from salon.fixtures where id = p_id and version = p_expected_version returning id, salon_code, fixture_key into gone;
  if gone.id is null then
    if exists (select 1 from salon.fixtures where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That fixture no longer exists' using errcode = 'SL404';
  end if;
  update salon.salons set fix_counts = salon._bump_fix_count(fix_counts, gone.fixture_key, -1) where code = gone.salon_code;
  return jsonb_build_object('id', gone.id, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_fixture(uuid, integer) from public, anon;
grant execute on function public.salon_remove_fixture(uuid, integer) to authenticated;

-- 3. Doors -----------------------------------------------------------------------------------------------
create function salon._check_door_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k = 'label' then
    perform salon._check_text(k, v, 40, true);
  elsif k in ('x', 'y') then
    perform salon._check_number(k, v, -1000, 5000);
  elsif k in ('w', 'h') then
    perform salon._check_number(k, v, 1, 5000);
  end if;
end;
$$;
revoke all on function salon._check_door_value(text, jsonb) from public, anon, authenticated;

create function public.salon_update_door(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['label', 'x', 'y', 'w', 'h'];
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_changes) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
    perform salon._check_door_value(k, v);
  end loop;
  update salon.doors d set
    label = case when p_changes ? 'label' then btrim(p_changes ->> 'label') else d.label end,
    x = case when p_changes ? 'x' then (p_changes ->> 'x')::numeric else d.x end,
    y = case when p_changes ? 'y' then (p_changes ->> 'y')::numeric else d.y end,
    w = case when p_changes ? 'w' then (p_changes ->> 'w')::numeric else d.w end,
    h = case when p_changes ? 'h' then (p_changes ->> 'h')::numeric else d.h end,
    version = d.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where d.id = p_id and d.version = p_expected_version
  returning d.id, d.version, d.updated_at into res;
  if not found then
    if exists (select 1 from salon.doors where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That door no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_door(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_door(uuid, integer, jsonb) to authenticated;

create function public.salon_add_door(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['label', 'x', 'y', 'w', 'h'];
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'label cannot be blank' using errcode = '22023';
  end if;
  for k in select unnest(allowed) loop
    if not (p_values ? k) then
      raise exception '% is required', k using errcode = '22023';
    end if;
  end loop;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new door', k using errcode = '22023';
    end if;
    perform salon._check_door_value(k, v);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:doors:' || p_code));
  insert into salon.doors (salon_code, sort, label, x, y, w, h, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('doors', p_code), btrim(p_values ->> 'label'), (p_values ->> 'x')::numeric, (p_values ->> 'y')::numeric,
          (p_values ->> 'w')::numeric, (p_values ->> 'h')::numeric, 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_door(text, jsonb) from public, anon;
grant execute on function public.salon_add_door(text, jsonb) to authenticated;

create function public.salon_remove_door(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone uuid;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  delete from salon.doors where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.doors where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That door no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_door(uuid, integer) from public, anon;
grant execute on function public.salon_remove_door(uuid, integer) to authenticated;

-- 4. Legend items ----------------------------------------------------------------------------------------
create function public.salon_update_legend_item(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_changes) loop
    if k <> 'item' then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
    perform salon._check_text('item', v, 200, true);
  end loop;
  update salon.legend_items l set
    item = btrim(p_changes ->> 'item'), version = l.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where l.id = p_id and l.version = p_expected_version
  returning l.id, l.version, l.updated_at into res;
  if not found then
    if exists (select 1 from salon.legend_items where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That legend item no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_legend_item(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_legend_item(uuid, integer, jsonb) to authenticated;

create function public.salon_add_legend_item(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'item') then
    raise exception 'item cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> 'item' then
      raise exception 'Field % cannot be set on a new legend item', k using errcode = '22023';
    end if;
    perform salon._check_text('item', v, 200, true);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:legend_items:' || p_code));
  insert into salon.legend_items (salon_code, sort, item, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('legend_items', p_code), btrim(p_values ->> 'item'), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_legend_item(text, jsonb) from public, anon;
grant execute on function public.salon_add_legend_item(text, jsonb) to authenticated;

create function public.salon_remove_legend_item(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone uuid;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  delete from salon.legend_items where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.legend_items where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That legend item no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_legend_item(uuid, integer) from public, anon;
grant execute on function public.salon_remove_legend_item(uuid, integer) to authenticated;

-- 5. ids for the page ------------------------------------------------------------------------------------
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
      ), '{}'::json),
      -- rooms in SALONS[code].rooms order; room_equipment: one list of bed ids per room, same order, beds in equip order
      'rooms', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select r.salon_code, json_agg(r.id order by r.sort) as ids from salon.rooms r group by r.salon_code) x
      ), '{}'::json),
      'fixtures', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select f.salon_code, json_agg(f.id order by f.sort) as ids from salon.fixtures f group by f.salon_code) x
      ), '{}'::json),
      'doors', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select d.salon_code, json_agg(d.id order by d.sort) as ids from salon.doors d group by d.salon_code) x
      ), '{}'::json),
      'legend_items', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select l.salon_code, json_agg(l.id order by l.sort) as ids from salon.legend_items l group by l.salon_code) x
      ), '{}'::json),
      'room_equipment', coalesce((
        select json_object_agg(x.salon_code, x.per_room)
        from (
          select r.salon_code,
                 json_agg(coalesce((select json_agg(e.id order by e.sort) from salon.room_equipment e
                                     where e.salon_code = r.salon_code and e.room_sort = r.sort), '[]'::json) order by r.sort) as per_room
          from salon.rooms r group by r.salon_code
        ) x
      ), '{}'::json)
    ), 1000001
  ) as k (key, value, ord);
$$;

-- 6. History / restore / revert / restore-record / removed list know the new tables --------------------------
create or replace function salon._editable_view(p_table text, p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_row is null then null else coalesce((
    select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb then '""'::jsonb else e.value end)
    from (
      select r.key, r.value from jsonb_each(p_row) r
      where (p_table = 'hvac_units' and r.key = any (array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                                                         'location_note', 'mfg', 'installed', 'retired', 'retired_date']))
         or (p_table = 'salons' and r.key = any (array['brand_code', 'phone', 'address', 'sqft', 'as_of', 'sheet', 'removed_note']))
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset']))
         or (p_table = 'fixtures' and r.key = any (array['fixture_key', 'what', 'x', 'y', 'inside']))
         or (p_table = 'doors' and r.key = any (array['label', 'x', 'y', 'w', 'h']))
         or (p_table = 'legend_items' and r.key = any (array['item']))
      union all
      select 'tv_' || t.key as key, t.value
      from jsonb_each(case when p_table = 'salons' and jsonb_typeof(p_row -> 'tv') = 'object' then p_row -> 'tv' else '{}'::jsonb end) t
      where t.key in ('counter', 'lobby', 'note')
    ) e), '{}'::jsonb) end;
$$;

create or replace function salon._restore_into(p_table text, p_id text, p_expected_version integer, p_column text, p_target jsonb, p_kind text, p_ref bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur jsonb;
  reply jsonb;
begin
  execute format('select to_jsonb(t) from salon.%I t where %s = $1', p_table, salon._row_key_sql(p_table)) into cur using p_id;
  if cur is null then
    raise exception 'That record no longer exists' using errcode = 'SL404';
  end if;
  if (salon._editable_view(p_table, cur) -> p_column) is not distinct from p_target then
    raise exception 'That value is already in place' using errcode = '22023';
  end if;
  perform salon.mark_change(p_kind, p_ref);
  if p_table = 'hvac_units' then
    reply := public.salon_update_hvac_unit(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'room_equipment' then
    reply := public.salon_update_bed(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'fixtures' then
    reply := public.salon_update_fixture(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'doors' then
    reply := public.salon_update_door(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'legend_items' then
    reply := public.salon_update_legend_item(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  else
    reply := public.salon_update_salon(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  end if;
  perform set_config('salon.change', '', true);
  return reply;
end;
$$;

create or replace function public.salon_restore_value(p_table text, p_id text, p_expected_version integer, p_column text, p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  vb jsonb;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items']) then
    raise exception 'Restore is not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  select * into a from app.audit_log where id = p_audit_id and table_name = p_table and row_id = p_id and action = 'update';
  if not found then
    raise exception 'That history entry does not exist' using errcode = '22023';
  end if;
  vb := salon._editable_view(p_table, a.before);
  if p_column is null or not (vb ? p_column) then
    raise exception 'Field % has no earlier value in that entry', coalesce(p_column, '(none)') using errcode = '22023';
  end if;
  return salon._restore_into(p_table, p_id, p_expected_version, p_column, vb -> p_column, 'restore', p_audit_id);
end;
$$;

create or replace function public.salon_revert_to_source(p_table text, p_id text, p_expected_version integer, p_column text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  snap jsonb;
  sv jsonb;
  seen integer;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items']) then
    raise exception 'Revert is not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  execute format('select source_snapshot from salon.%I where %s = $1', p_table, salon._row_key_sql(p_table)) into snap using p_id;
  get diagnostics seen = row_count;
  if seen = 0 then
    raise exception 'That record no longer exists' using errcode = 'SL404';
  end if;
  sv := salon._editable_view(p_table, snap);
  if sv is null or p_column is null or not (sv ? p_column) then
    raise exception 'There is no imported value for %', coalesce(p_column, '(none)') using errcode = '22023';
  end if;
  return salon._restore_into(p_table, p_id, p_expected_version, p_column, sv -> p_column, 'revert', null);
end;
$$;

create or replace function public.salon_restore_row(p_table text, p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  h salon.hvac_units;
  b salon.room_equipment;
  room_uuid uuid;
  room_row record;
  problem text;
  res record;
  row_j jsonb;
  gone_id text;
  nxt integer;
  sc text;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items']) then
    raise exception 'Restoring records is not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  select * into a from app.audit_log where id = p_audit_id and table_name = p_table and action = 'delete';
  if not found then
    raise exception 'That history entry is not a removed record' using errcode = '22023';
  end if;

  if p_table = 'hvac_units' then
    h := jsonb_populate_record(null::salon.hvac_units, a.before);
    perform pg_advisory_xact_lock(hashtext('salon_add_hvac_unit:' || h.salon_code));
    if exists (select 1 from salon.hvac_units where id = h.id) then
      raise exception 'That record is already back' using errcode = '22023';
    end if;
    if not exists (select 1 from salon.salons where code = h.salon_code) then
      raise exception 'That salon no longer exists' using errcode = 'SL404';
    end if;
    if exists (select 1 from salon.hvac_units u where u.salon_code = h.salon_code and lower(btrim(u.tag)) = lower(btrim(h.tag))) then
      raise exception 'tag % is already used at this salon. Rename that unit first, then restore.', btrim(h.tag) using errcode = '22023';
    end if;
    if exists (select 1 from salon.hvac_units where salon_code = h.salon_code and sort = h.sort) then
      select coalesce(max(sort), 0) + 1 into h.sort from salon.hvac_units where salon_code = h.salon_code;
    end if;
    perform salon.mark_change('restore', p_audit_id);
    insert into salon.hvac_units (salon_code, sort, tag, pos, make, model, tons, style, sn, type, duct, fuel, location_note, mfg, age,
                                  installed, retired, retired_date, id, version, origin, source_snapshot, updated_by, updated_at)
    values (h.salon_code, h.sort, h.tag, h.pos, h.make, h.model, h.tons, h.style, h.sn, h.type, h.duct, h.fuel, h.location_note, h.mfg,
            h.age, h.installed, h.retired, h.retired_date, h.id, h.version + 1, 'manual', h.source_snapshot, (select auth.uid()), now())
    returning id, version, updated_at into res;
  elsif p_table = 'room_equipment' then
    b := jsonb_populate_record(null::salon.room_equipment, a.before);
    select id, level, room_id into room_row from salon.rooms where salon_code = b.salon_code and sort = b.room_sort;
    room_uuid := room_row.id;
    if room_uuid is null then
      raise exception 'That room no longer exists' using errcode = 'SL404';
    end if;
    problem := salon._bed_room_problem(room_row.room_id, room_row.level);
    if problem is not null then
      raise exception '%', replace(problem, 'then add the bed', 'then restore the bed') using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtext('salon_bed_sn:' || b.salon_code));
    perform pg_advisory_xact_lock(hashtext('salon_add_bed:' || room_uuid::text));
    if exists (select 1 from salon.room_equipment where id = b.id) then
      raise exception 'That record is already back' using errcode = '22023';
    end if;
    if salon._bed_sn_taken(b.salon_code, b.sn, null) then
      raise exception 'sn % is already used by another bed at this salon. Change that bed first, then restore.', btrim(b.sn) using errcode = '22023';
    end if;
    if exists (select 1 from salon.room_equipment where salon_code = b.salon_code and room_sort = b.room_sort and sort = b.sort) then
      select coalesce(max(sort), 0) + 1 into b.sort from salon.room_equipment where salon_code = b.salon_code and room_sort = b.room_sort;
    end if;
    perform salon.mark_change('restore', p_audit_id);
    insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, asset,
                                      id, version, origin, source_snapshot, updated_by, updated_at)
    values (b.salon_code, b.room_sort, b.sort, b.model, b.sn, b.time, b.variant, b.notes, b.installed, b.mfg, b.article, b.asset,
            b.id, b.version + 1, 'manual', b.source_snapshot, (select auth.uid()), now())
    returning id, version, updated_at into res;
    update salon.rooms set equip_present = true where id = room_uuid and not equip_present;
  else
    -- fixtures, doors, legend items: put the removed row back as it was (same id and position, imported original kept)
    sc := a.before ->> 'salon_code';
    perform pg_advisory_xact_lock(hashtext('salon_rows:' || p_table || ':' || sc));
    if not exists (select 1 from salon.salons where code = sc) then
      raise exception 'That salon no longer exists' using errcode = 'SL404';
    end if;
    execute format('select id::text from salon.%I where id = $1::uuid', p_table) into gone_id using a.before ->> 'id';
    if gone_id is not null then
      raise exception 'That record is already back' using errcode = '22023';
    end if;
    nxt := (a.before ->> 'sort')::integer;
    execute format('select exists (select 1 from salon.%I where salon_code = $1 and sort = $2)', p_table) into problem using sc, nxt;
    if problem::boolean then
      execute format('select coalesce(max(sort), 0) + 1 from salon.%I where salon_code = $1', p_table) into nxt using sc;
    end if;
    row_j := a.before || jsonb_build_object('sort', nxt, 'version', (a.before ->> 'version')::integer + 1, 'origin', 'manual',
                                            'updated_by', (select auth.uid()), 'updated_at', now());
    perform salon.mark_change('restore', p_audit_id);
    execute format('insert into salon.%I select * from jsonb_populate_record(null::salon.%I, $1) returning id, version, updated_at', p_table, p_table)
      into res using row_j;
    if p_table = 'fixtures' then
      update salon.salons set fix_counts = salon._bump_fix_count(fix_counts, a.before ->> 'fixture_key', 1) where code = sc;
    end if;
  end if;
  perform set_config('salon.change', '', true);
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;

create or replace function public.salon_removed_records(p_table text, p_salon_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select app.has_role('salon_editor')) and (select app.has_role('salon_viewer'))) then
    raise exception 'Not authorized to read Salon history' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items']) then
    raise exception 'Removed records are not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'audit_id', d.id, 'row_id', d.row_id, 'at', d.at,
             'by', (select p.display_name from app.profiles p where p.user_id = d.user_id),
             'room_row_id', case when p_table = 'room_equipment'
                              then (select r.id from salon.rooms r where r.salon_code = p_salon_code and r.sort = (d.before ->> 'room_sort')::integer) end,
             'label', case p_table
                        when 'hvac_units' then concat_ws(' · ', nullif(d.before ->> 'pos', ''), nullif(d.before ->> 'tag', ''), nullif(d.before ->> 'make', ''))
                        when 'fixtures' then concat_ws(' · ', d.before ->> 'fixture_key', nullif(d.before ->> 'what', ''), '(' || (d.before ->> 'x') || ', ' || (d.before ->> 'y') || ')')
                        when 'doors' then d.before ->> 'label'
                        when 'legend_items' then d.before ->> 'item'
                        else concat_ws(' · ',
                               (select 'Rm ' || r.room_id from salon.rooms r where r.salon_code = p_salon_code and r.sort = (d.before ->> 'room_sort')::integer and r.room_id is not null),
                               (select m.short from salon.equipment_models m where m.model_key = d.before ->> 'model'),
                               nullif(d.before ->> 'sn', '')) end)
           order by d.id desc)
    from (
      select distinct on (a.row_id) a.*
      from app.audit_log a
      where a.table_name = p_table and a.action = 'delete' and a.before ->> 'salon_code' = p_salon_code
      order by a.row_id, a.id desc
    ) d
    where not exists (select 1 from salon.hvac_units u where p_table = 'hvac_units' and u.id::text = d.row_id)
      and not exists (select 1 from salon.room_equipment e where p_table = 'room_equipment' and e.id::text = d.row_id)
      and not exists (select 1 from salon.fixtures f where p_table = 'fixtures' and f.id::text = d.row_id)
      and not exists (select 1 from salon.doors o where p_table = 'doors' and o.id::text = d.row_id)
      and not exists (select 1 from salon.legend_items l where p_table = 'legend_items' and l.id::text = d.row_id)
  ), '[]'::jsonb);
end;
$$;
