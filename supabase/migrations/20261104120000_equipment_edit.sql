-- Phase 2c-3: Equipment (beds in rooms), wired into history/restore from the start.
-- Forward-only. Also fixes QA's finding on slice 2c-2b: restoring a removed HVAC unit
-- must not bring back a duplicate tag.
--
--  * ids gains rooms and room_equipment so the page knows which row each room/bed is.
--  * public.salon_update_bed / salon_add_bed / salon_remove_bed copy the HVAC pattern
--    (security definer, salon_editor check, expected version, per-field 22023 messages,
--    SL409/SL404, audited, reply {id, version, updated_at}, origin 'manual' on adds).
--  * History/restore/revert and 'restore this record' now know room_equipment.
--  * A bed room with no bed is stored as equip [] (rooms.equip_present is set on add and
--    never cleared), as decided for the Data Gaps work.

-- 1. ids ------------------------------------------------------------------------------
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

revoke all on function salon.build_dataset() from public, anon;
grant execute on function salon.build_dataset() to authenticated, service_role;

-- 2. Bed rules --------------------------------------------------------------------------
create function salon._check_bed_value(k text, v jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  limits jsonb := '{"model":60,"sn":60,"time":40,"variant":60,"installed":40,"mfg":40,"article":60}';
  t text;
  n integer;
begin
  if k = 'notes' then
    if jsonb_typeof(v) <> 'array' then
      raise exception 'notes must be a list of text' using errcode = '22023';
    end if;
    select count(*) into n from jsonb_array_elements(v);
    if n > 20 then
      raise exception 'notes has too many items (at most 20)' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string') then
      raise exception 'notes must be a list of text' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements_text(v) e where length(btrim(e)) > 200) then
      raise exception 'notes has a note longer than 200 characters' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements_text(v) e where e ~ '[[:cntrl:]]') then
      raise exception 'notes cannot contain line breaks or control characters' using errcode = '22023';
    end if;
    return;
  end if;
  if jsonb_typeof(v) <> 'string' then
    raise exception '% must be text', k using errcode = '22023';
  end if;
  t := btrim(v #>> '{}');
  if length(t) > (limits ->> k)::integer then
    raise exception '% is too long (at most % characters)', k, limits ->> k using errcode = '22023';
  end if;
  if t ~ '[[:cntrl:]]' then
    raise exception '% cannot contain line breaks or control characters', k using errcode = '22023';
  end if;
  if k = 'model' then
    if t = '' then
      raise exception 'model cannot be blank' using errcode = '22023';
    end if;
    if not exists (select 1 from salon.equipment_models m where m.model_key = t) then
      raise exception 'model % is not a known bed model', t using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_bed_value(text, jsonb) from public, anon, authenticated;

-- Serial numbers are unique per salon (ignoring case and spaces) when they are not blank.
create function salon._bed_sn_taken(p_salon text, p_sn text, p_except uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select btrim(coalesce(p_sn, '')) <> '' and exists (
    select 1 from salon.room_equipment e
    where e.salon_code = p_salon and (p_except is null or e.id <> p_except) and lower(btrim(e.sn)) = lower(btrim(p_sn)));
$$;
revoke all on function salon._bed_sn_taken(text, text, uuid) from public, anon, authenticated;

create function salon._clean_notes(p_notes jsonb)
returns json
language sql
immutable
set search_path = ''
as $$
  select coalesce((select json_agg(btrim(e)) from jsonb_array_elements_text(p_notes) e where btrim(e) <> ''), '[]'::json);
$$;
revoke all on function salon._clean_notes(jsonb) from public, anon, authenticated;

-- A bed only shows on the Equipment tab when its room is a bed room (levels l4, vpro, l3, l2, l1,
-- spa). Rooms listed as Empty or Utility have no card there, so a bed added to one would be saved
-- but invisible. Until the room's level can be changed (Floor Plan editing), those rooms are refused.
create function salon._bed_room_problem(p_room_id text, p_level text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_level = any (array['l4', 'vpro', 'l3', 'l2', 'l1', 'spa']) then null
    else coalesce('Rm ' || nullif(p_room_id, ''), 'This space') || ' is listed as '
         || case p_level when 'empty' then 'Empty' when 'util' then 'Utility' else coalesce(p_level, 'unknown') end
         || ' on the plan. Change the room first (Floor Plan editing is coming), then add the bed.' end;
$$;
revoke all on function salon._bed_room_problem(text, text) from public, anon, authenticated;

-- 3. Update / add / remove a bed ----------------------------------------------------------
create function public.salon_update_bed(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article'];
  k   text;
  v   jsonb;
  sc  text;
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
    perform salon._check_bed_value(k, v);
  end loop;

  if p_changes ? 'sn' then
    select salon_code into sc from salon.room_equipment where id = p_id;
    if sc is not null then
      perform pg_advisory_xact_lock(hashtext('salon_bed_sn:' || sc));
      if salon._bed_sn_taken(sc, p_changes ->> 'sn', p_id) then
        raise exception 'sn % is already used by another bed at this salon', btrim(p_changes ->> 'sn') using errcode = '22023';
      end if;
    end if;
  end if;

  update salon.room_equipment b set
    model      = case when p_changes ? 'model' then btrim(p_changes ->> 'model') else b.model end,
    sn         = case when p_changes ? 'sn' then btrim(p_changes ->> 'sn') else b.sn end,
    time       = case when p_changes ? 'time' then btrim(p_changes ->> 'time') else b.time end,
    variant    = case when p_changes ? 'variant' then btrim(p_changes ->> 'variant') else b.variant end,
    notes      = case when p_changes ? 'notes' then salon._clean_notes(p_changes -> 'notes') else b.notes end,
    installed  = case when p_changes ? 'installed' then nullif(btrim(p_changes ->> 'installed'), '') else b.installed end,
    mfg        = case when p_changes ? 'mfg' then nullif(btrim(p_changes ->> 'mfg'), '') else b.mfg end,
    article    = case when p_changes ? 'article' then nullif(btrim(p_changes ->> 'article'), '') else b.article end,
    version    = b.version + 1,
    origin     = 'manual',
    updated_by = (select auth.uid()),
    updated_at = now()
  where b.id = p_id and b.version = p_expected_version
  returning b.id, b.version, b.updated_at into res;

  if not found then
    if exists (select 1 from salon.room_equipment where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That bed no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_bed(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_bed(uuid, integer, jsonb) to authenticated;

create function public.salon_add_bed(p_room_id uuid, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article'];
  k   text;
  v   jsonb;
  rm  record;
  nxt integer;
  res record;
  problem text;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'model') then
    raise exception 'model cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new bed', k using errcode = '22023';
    end if;
    perform salon._check_bed_value(k, v);
  end loop;
  select salon_code, sort, level, room_id into rm from salon.rooms where id = p_room_id;
  if not found then
    raise exception 'That room no longer exists' using errcode = 'SL404';
  end if;
  problem := salon._bed_room_problem(rm.room_id, rm.level);
  if problem is not null then
    raise exception '%', problem using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_bed_sn:' || rm.salon_code));
  perform pg_advisory_xact_lock(hashtext('salon_add_bed:' || p_room_id::text));
  if salon._bed_sn_taken(rm.salon_code, p_values ->> 'sn', null) then
    raise exception 'sn % is already used by another bed at this salon', btrim(p_values ->> 'sn') using errcode = '22023';
  end if;
  -- Never reuse a position a removed bed had, so a removed bed can always come back to its place.
  select greatest(
           coalesce((select max(e.sort) from salon.room_equipment e where e.salon_code = rm.salon_code and e.room_sort = rm.sort), 0),
           coalesce((select max((a.before ->> 'sort')::integer) from app.audit_log a
                      where a.table_name = 'room_equipment' and a.action = 'delete'
                        and a.before ->> 'salon_code' = rm.salon_code and (a.before ->> 'room_sort')::integer = rm.sort), 0)) + 1
    into nxt;
  insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, origin, updated_by, updated_at)
  values (rm.salon_code, rm.sort, nxt, btrim(p_values ->> 'model'), btrim(coalesce(p_values ->> 'sn', '')), btrim(coalesce(p_values ->> 'time', '')),
          btrim(coalesce(p_values ->> 'variant', '')), case when p_values ? 'notes' then salon._clean_notes(p_values -> 'notes') else '[]'::json end,
          nullif(btrim(p_values ->> 'installed'), ''), nullif(btrim(p_values ->> 'mfg'), ''), nullif(btrim(p_values ->> 'article'), ''),
          'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  -- The room now lists its beds (an empty list stays an empty list, never "no list").
  update salon.rooms set equip_present = true where id = p_room_id and not equip_present;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_bed(uuid, jsonb) from public, anon;
grant execute on function public.salon_add_bed(uuid, jsonb) to authenticated;

create function public.salon_remove_bed(p_id uuid, p_expected_version integer)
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
  -- The audit trigger keeps the whole row (imported original too) as the before-image.
  -- The room keeps equip_present, so it reads equip [] rather than "no list".
  delete from salon.room_equipment where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.room_equipment where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That bed no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_bed(uuid, integer) from public, anon;
grant execute on function public.salon_remove_bed(uuid, integer) to authenticated;

-- 4. History / restore / revert know beds ------------------------------------------------------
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
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article']))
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment']) then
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

-- 5. Bring a removed record back (HVAC unit or bed) ---------------------------------------------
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
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment']) then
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
  else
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
    insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article,
                                      id, version, origin, source_snapshot, updated_by, updated_at)
    values (b.salon_code, b.room_sort, b.sort, b.model, b.sn, b.time, b.variant, b.notes, b.installed, b.mfg, b.article,
            b.id, b.version + 1, 'manual', b.source_snapshot, (select auth.uid()), now())
    returning id, version, updated_at into res;
    update salon.rooms set equip_present = true where id = room_uuid and not equip_present;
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment']) then
    raise exception 'Removed records are not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'audit_id', d.id, 'row_id', d.row_id, 'at', d.at,
             'by', (select p.display_name from app.profiles p where p.user_id = d.user_id),
             'room_row_id', case when p_table = 'room_equipment'
                              then (select r.id from salon.rooms r where r.salon_code = p_salon_code and r.sort = (d.before ->> 'room_sort')::integer) end,
             'label', case when p_table = 'hvac_units'
                        then concat_ws(' · ', nullif(d.before ->> 'pos', ''), nullif(d.before ->> 'tag', ''), nullif(d.before ->> 'make', ''))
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
  ), '[]'::jsonb);
end;
$$;

-- 6. Helpers are only called from the definer functions above, so nobody needs to execute them directly.
revoke all on function salon._check_hvac_value(text, jsonb) from public, anon, authenticated;
revoke all on function salon._editable_view(text, jsonb) from public, anon, authenticated;
revoke all on function salon._row_key_sql(text) from public, anon, authenticated;
