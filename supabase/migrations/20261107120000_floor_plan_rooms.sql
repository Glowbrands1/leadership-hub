-- Floor Plan and Dimensions: room fields, adding and removing rooms, with history and restore.
-- Forward-only; HVAC/bed pattern (security definer, salon_editor check, expected version, per-field
-- 22023 messages, SL409/SL404, audited, origin 'manual' on adds, reply {id, version, updated_at}).
--
-- Rules that keep the page consistent:
--  * a room listed as Empty or Utility cannot hold beds (they would have no card on the Equipment tab):
--    changing a room to Empty/Utility is refused while it has beds, and removing a room is refused
--    while it has beds ("remove the beds first"), so no bed is ever hidden or silently deleted;
--  * a bed room (Level 4, Versa Pro, Level 3, 2, 1, Spa) needs a room number;
--  * a room number is unique at its salon, and a room referenced by the discrepancy register cannot be
--    renumbered or removed until that item is dealt with;
--  * x/y -1000..5000 (rooms may sit just outside the plan), w/h 1..5000, at most 3 decimals;
--  * positions are never reused, so a removed room can always come back to its place.

create function salon._check_room_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k = 'room_id' then
    perform salon._check_text(k, v, 8, false);
    if btrim(v #>> '{}') <> '' and btrim(v #>> '{}') !~ '^[A-Za-z0-9]+$' then
      raise exception 'room_id must be letters or digits, or blank' using errcode = '22023';
    end if;
  elsif k = 'level' then
    perform salon._check_text(k, v, 8, true);
    if btrim(v #>> '{}') <> all (array['l1', 'l2', 'l3', 'l4', 'vpro', 'spa', 'empty', 'util']) then
      raise exception 'level must be one of l1, l2, l3, l4, vpro, spa, empty, util' using errcode = '22023';
    end if;
  elsif k in ('label', 'dims', 'map_label') then
    perform salon._check_text(k, v, 40, false);
  elsif k in ('x', 'y') then
    perform salon._check_number(k, v, -1000, 5000);
  elsif k in ('w', 'h') then
    perform salon._check_number(k, v, 1, 5000);
  elsif k in ('inactive', 'stand_up') then
    if jsonb_typeof(v) <> 'boolean' then
      raise exception '% must be true or false', k using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_room_value(text, jsonb) from public, anon, authenticated;

create function salon._level_name(p_level text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_level when 'empty' then 'Empty' when 'util' then 'Utility' when 'vpro' then 'Versa Pro' when 'spa' then 'Spa'
                      else 'Level ' || upper(right(p_level, 1)) end;
$$;
revoke all on function salon._level_name(text) from public, anon, authenticated;

-- What would be wrong with a room that ends up with these values? Null when nothing.
create function salon._room_problem(p_salon text, p_sort integer, p_room_id text, p_level text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  beds integer;
  label text := case when nullif(p_room_id, '') is null then 'This room' else 'Rm ' || p_room_id end;
begin
  select count(*) into beds from salon.room_equipment e where e.salon_code = p_salon and e.room_sort = p_sort;
  if p_level in ('empty', 'util') and beds > 0 then
    return label || ' has ' || beds || ' bed' || case when beds = 1 then '' else 's' end || '. Remove them first, then set the room to '
           || salon._level_name(p_level) || '.';
  end if;
  if p_level not in ('empty', 'util') and nullif(p_room_id, '') is null then
    return 'A bed room needs a room number.';
  end if;
  return null;
end;
$$;
revoke all on function salon._room_problem(text, integer, text, text) from public, anon, authenticated;

create function salon._room_referenced(p_salon text, p_room_id text)
returns text
language sql
stable
set search_path = ''
as $$
  select k.discrepancy_id from salon.discrepancy_links k
  where k.kind = 'rooms' and k.salon_code = p_salon and k.room_id = p_room_id limit 1;
$$;
revoke all on function salon._room_referenced(text, text) from public, anon, authenticated;

create function public.salon_update_room(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['room_id', 'x', 'y', 'w', 'h', 'level', 'label', 'dims', 'map_label', 'stand_up', 'inactive'];
  k text;
  v jsonb;
  cur record;
  new_id text;
  new_level text;
  problem text;
  ref text;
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
    perform salon._check_room_value(k, v);
  end loop;

  select salon_code, sort, room_id, level into cur from salon.rooms where id = p_id;
  if cur.salon_code is not null then
    perform pg_advisory_xact_lock(hashtext('salon_rows:rooms:' || cur.salon_code));
    new_id := case when p_changes ? 'room_id' then nullif(btrim(p_changes ->> 'room_id'), '') else cur.room_id end;
    new_level := case when p_changes ? 'level' then btrim(p_changes ->> 'level') else cur.level end;
    if p_changes ? 'room_id' and new_id is distinct from cur.room_id then
      if new_id is not null and exists (select 1 from salon.rooms r where r.salon_code = cur.salon_code and r.room_id = new_id and r.id <> p_id) then
        raise exception 'Rm % already exists at this salon', new_id using errcode = '22023';
      end if;
      ref := salon._room_referenced(cur.salon_code, cur.room_id);
      if ref is not null then
        raise exception 'Rm % is referenced by item % in the register. Deal with that item first, then change the number.', cur.room_id, ref using errcode = '22023';
      end if;
    end if;
    if p_changes ? 'room_id' or p_changes ? 'level' then
      problem := salon._room_problem(cur.salon_code, cur.sort, new_id, new_level);
      if problem is not null then
        raise exception '%', problem using errcode = '22023';
      end if;
    end if;
  end if;

  update salon.rooms r set
    room_id   = case when p_changes ? 'room_id' then nullif(btrim(p_changes ->> 'room_id'), '') else r.room_id end,
    x         = case when p_changes ? 'x' then (p_changes ->> 'x')::numeric else r.x end,
    y         = case when p_changes ? 'y' then (p_changes ->> 'y')::numeric else r.y end,
    w         = case when p_changes ? 'w' then (p_changes ->> 'w')::numeric else r.w end,
    h         = case when p_changes ? 'h' then (p_changes ->> 'h')::numeric else r.h end,
    level     = case when p_changes ? 'level' then btrim(p_changes ->> 'level') else r.level end,
    label     = case when p_changes ? 'label' then nullif(btrim(p_changes ->> 'label'), '') else r.label end,
    dims      = case when p_changes ? 'dims' then nullif(btrim(p_changes ->> 'dims'), '') else r.dims end,
    map_label = case when p_changes ? 'map_label' then nullif(btrim(p_changes ->> 'map_label'), '') else r.map_label end,
    stand_up  = case when p_changes ? 'stand_up' then (case when (p_changes ->> 'stand_up')::boolean then true end) else r.stand_up end,
    inactive  = case when p_changes ? 'inactive' then (case when (p_changes ->> 'inactive')::boolean then true end) else r.inactive end,
    version = r.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where r.id = p_id and r.version = p_expected_version
  returning r.id, r.version, r.updated_at into res;

  if not found then
    if exists (select 1 from salon.rooms where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That room no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_room(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_room(uuid, integer, jsonb) to authenticated;

create function public.salon_add_room(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['room_id', 'x', 'y', 'w', 'h', 'level', 'label', 'dims', 'map_label', 'stand_up', 'inactive'];
  k text;
  v jsonb;
  new_id text;
  new_level text;
  nxt integer;
  problem text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'level is required' using errcode = '22023';
  end if;
  for k in select unnest(array['level', 'x', 'y', 'w', 'h']) loop
    if not (p_values ? k) then
      raise exception '% is required', k using errcode = '22023';
    end if;
  end loop;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new room', k using errcode = '22023';
    end if;
    perform salon._check_room_value(k, v);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:rooms:' || p_code));
  new_id := nullif(btrim(p_values ->> 'room_id'), '');
  new_level := btrim(p_values ->> 'level');
  if new_id is not null and exists (select 1 from salon.rooms r where r.salon_code = p_code and r.room_id = new_id) then
    raise exception 'Rm % already exists at this salon', new_id using errcode = '22023';
  end if;
  nxt := salon._next_sort('rooms', p_code);
  problem := salon._room_problem(p_code, nxt, new_id, new_level);
  if problem is not null then
    raise exception '%', problem using errcode = '22023';
  end if;
  insert into salon.rooms (salon_code, sort, room_id, x, y, w, h, level, label, equip_present, inactive, stand_up, dims, map_label, origin, updated_by, updated_at)
  values (p_code, nxt, new_id, (p_values ->> 'x')::numeric, (p_values ->> 'y')::numeric, (p_values ->> 'w')::numeric, (p_values ->> 'h')::numeric, new_level,
          nullif(btrim(p_values ->> 'label'), ''), false,
          case when coalesce((p_values ->> 'inactive')::boolean, false) then true end, case when coalesce((p_values ->> 'stand_up')::boolean, false) then true end,
          nullif(btrim(p_values ->> 'dims'), ''), nullif(btrim(p_values ->> 'map_label'), ''), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_room(text, jsonb) from public, anon;
grant execute on function public.salon_add_room(text, jsonb) to authenticated;

create function public.salon_remove_room(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur record;
  beds integer;
  ref text;
  gone uuid;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  select salon_code, sort, room_id into cur from salon.rooms where id = p_id;
  if cur.salon_code is not null then
    perform pg_advisory_xact_lock(hashtext('salon_rows:rooms:' || cur.salon_code));
    if cur.room_id is not null then
      ref := salon._room_referenced(cur.salon_code, cur.room_id);
      if ref is not null then
        raise exception 'Rm % is referenced by item % in the register. Deal with that item first, then remove the room.', cur.room_id, ref using errcode = '22023';
      end if;
    end if;
    select count(*) into beds from salon.room_equipment e where e.salon_code = cur.salon_code and e.room_sort = cur.sort;
    if beds > 0 then
      raise exception '% still has % bed%. Remove them first, then remove the room.',
        case when cur.room_id is null then 'This room' else 'Rm ' || cur.room_id end, beds, case when beds = 1 then '' else 's' end using errcode = '22023';
    end if;
  end if;
  delete from salon.rooms where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.rooms where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That room no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_room(uuid, integer) from public, anon;
grant execute on function public.salon_remove_room(uuid, integer) to authenticated;

-- History / restore / revert / restore-record / removed list know rooms ---------------------------------------
create or replace function salon._editable_view(p_table text, p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_row is null then null else coalesce((
    select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb then (case when e.key in ('inactive', 'stand_up') then 'false'::jsonb else '""'::jsonb end) else e.value end)
    from (
      select r.key, r.value from jsonb_each(p_row) r
      where (p_table = 'hvac_units' and r.key = any (array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                                                         'location_note', 'mfg', 'installed', 'retired', 'retired_date']))
         or (p_table = 'salons' and r.key = any (array['brand_code', 'phone', 'address', 'sqft', 'as_of', 'sheet', 'removed_note']))
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset']))
         or (p_table = 'fixtures' and r.key = any (array['fixture_key', 'what', 'x', 'y', 'inside']))
         or (p_table = 'doors' and r.key = any (array['label', 'x', 'y', 'w', 'h']))
         or (p_table = 'legend_items' and r.key = any (array['item']))
         or (p_table = 'rooms' and r.key = any (array['room_id', 'x', 'y', 'w', 'h', 'level', 'label', 'dims', 'map_label', 'stand_up', 'inactive']))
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
  elsif p_table = 'rooms' then
    reply := public.salon_update_room(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms']) then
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
    if p_table = 'rooms' and nullif(a.before ->> 'room_id', '') is not null
       and exists (select 1 from salon.rooms r where r.salon_code = sc and r.room_id = a.before ->> 'room_id') then
      raise exception 'Rm % already exists at this salon. Change that room first, then restore.', a.before ->> 'room_id' using errcode = '22023';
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms']) then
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
                        when 'rooms' then concat_ws(' · ', case when nullif(d.before ->> 'room_id', '') is not null then 'Rm ' || (d.before ->> 'room_id') end, nullif(d.before ->> 'label', ''), nullif(d.before ->> 'dims', ''))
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
      and not exists (select 1 from salon.rooms m where p_table = 'rooms' and m.id::text = d.row_id)
  ), '[]'::jsonb);
end;
$$;
