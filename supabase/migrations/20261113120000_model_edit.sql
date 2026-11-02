-- Bed Models & Lamps: edit, add and remove bed models, with history and restore. Forward-only; the HVAC / bed / room
-- pattern (security definer, search_path '', salon_editor check, expected version, per-field 22023 messages, SL409/SL404,
-- audited by the table trigger, origin 'manual' on adds, reply {key, version, updated_at}).
--
-- Rules:
--  * a model's key (model_key) never changes and is never reused: a new model's key is made from its name and never
--    equals a live key or the key of a model that was removed (that removed model can be restored under it);
--  * a model cannot be removed while any bed uses it ('N beds use this model: remove or change them first'); a bed that
--    was removed from the Hub can only be restored while its model exists;
--  * lamps keep the exact shape the page and the build use: a list of rows [position, count, watts, part number, description];
--  * History / Restore / Revert to imported work for models (the key is text, not a uuid); an empty total or lamp note
--    comes back exactly as it was (NULL stays NULL).
-- (History/restore functions are redefined in place; see section 4.)
-- The import engine is unchanged: its spec already compares models field by field.

-- 1. Models are identified by their key -------------------------------------------------------------------------------
create or replace function salon._row_key_sql(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table when 'salons' then 'code' when 'leases' then 'salon_code' when 'equipment_models' then 'model_key' else 'id::text' end;
$$;

-- 2. Checks -----------------------------------------------------------------------------------------------------------
create function salon._check_lamps(v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  r record;
  t text;
begin
  if jsonb_typeof(v) <> 'array' then
    raise exception 'lamps must be a list of lamp rows' using errcode = '22023';
  end if;
  if jsonb_array_length(v) > 40 then
    raise exception 'lamps has too many rows (at most 40)' using errcode = '22023';
  end if;
  for r in select e.value as row, e.ord::integer as n from jsonb_array_elements(v) with ordinality as e (value, ord) loop
    if jsonb_typeof(r.row) <> 'array' or jsonb_array_length(r.row) <> 5 then
      raise exception 'lamp row % must have 5 parts: position, count, watts, part number, description', r.n using errcode = '22023';
    end if;
    if jsonb_typeof(r.row -> 0) <> 'string' or jsonb_typeof(r.row -> 2) <> 'string' or jsonb_typeof(r.row -> 3) <> 'string' or jsonb_typeof(r.row -> 4) <> 'string' then
      raise exception 'lamp row %: position, watts, part number and description must be text', r.n using errcode = '22023';
    end if;
    if jsonb_typeof(r.row -> 1) <> 'number' or (r.row ->> 1) !~ '^[0-9]{1,3}$' then
      raise exception 'lamp row %: count must be a whole number from 0 to 999', r.n using errcode = '22023';
    end if;
    if btrim(r.row ->> 0) = '' then
      raise exception 'lamp row %: position cannot be blank', r.n using errcode = '22023';
    end if;
    for t in select (r.row ->> 0) union all select (r.row ->> 2) union all select (r.row ->> 3) union all select (r.row ->> 4) loop
      if t ~ '[[:cntrl:]]' then
        raise exception 'lamp row % cannot contain line breaks or control characters', r.n using errcode = '22023';
      end if;
    end loop;
    if length(btrim(r.row ->> 0)) > 40 or length(btrim(r.row ->> 2)) > 40 or length(btrim(r.row ->> 3)) > 40 then
      raise exception 'lamp row %: position, watts and part number are at most 40 characters', r.n using errcode = '22023';
    end if;
    if length(btrim(r.row ->> 4)) > 200 then
      raise exception 'lamp row %: description is at most 200 characters', r.n using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function salon._check_lamps(jsonb) from public, anon, authenticated;

create function salon._check_model_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k = 'name' then
    perform salon._check_text(k, v, 80, true);
  elsif k = 'short' then
    perform salon._check_text(k, v, 40, true);
  elsif k = 'maker' then
    perform salon._check_text(k, v, 100, true);
  elsif k = 'time' then
    perform salon._check_text(k, v, 20, false);
  elsif k = 'level' then
    perform salon._check_text(k, v, 8, true);
    if btrim(v #>> '{}') <> all (array['l4', 'vpro', 'l3', 'l2', 'l1', 'spa']) then
      raise exception 'level must be one of l4, vpro, l3, l2, l1, spa' using errcode = '22023';
    end if;
  elsif k = 'total' then
    if jsonb_typeof(v) = 'null' or v = '""'::jsonb then
      return;
    end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]{1,2}$' or (v #>> '{}')::integer not between 1 and 99 then
      raise exception 'total must be a whole number from 1 to 99, or blank' using errcode = '22023';
    end if;
  elsif k = 'lamp_note' then
    perform salon._check_text_ml(k, v, 600, false);
  elsif k = 'lamps' then
    perform salon._check_lamps(v);
  end if;
end;
$$;
revoke all on function salon._check_model_value(text, jsonb) from public, anon, authenticated;

-- A model's key from its name: lower case letters and digits, at most 30, never one that is or was in use.
create function salon._new_model_key(p_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  base text := left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '', 'g'), 26);
  k text;
  n integer := 1;
begin
  if base = '' then
    base := 'model';
  end if;
  k := base;
  while exists (select 1 from salon.equipment_models m where m.model_key = k)
        or exists (select 1 from app.audit_log a where a.table_name = 'equipment_models' and a.action = 'delete' and a.before ->> 'model_key' = k) loop
    n := n + 1;
    k := base || n::text;
  end loop;
  return k;
end;
$$;
revoke all on function salon._new_model_key(text) from public, anon, authenticated;

-- A bed's model must exist, and keep existing until the bed is saved (a removal of the model waits for this change).
create or replace function salon._check_bed_value(k text, v jsonb)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  limits jsonb := '{"model":60,"sn":60,"time":40,"variant":60,"installed":40,"mfg":40,"article":60,"asset":40}';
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
  if jsonb_typeof(v) = 'null' and k in ('installed', 'mfg', 'article', 'asset') then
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
    perform 1 from salon.equipment_models m where m.model_key = t for share;
    if not found then
      raise exception 'model % is not a known bed model', t using errcode = '22023';
    end if;
  end if;
end;
$$;

-- 3. Update / add / remove ------------------------------------------------------------------------------------------------
create function public.salon_update_model(p_key text, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lamp_note'];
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
    perform salon._check_model_value(k, v);
  end loop;
  update salon.equipment_models m set
    name      = case when p_changes ? 'name' then btrim(p_changes ->> 'name') else m.name end,
    short     = case when p_changes ? 'short' then btrim(p_changes ->> 'short') else m.short end,
    maker     = case when p_changes ? 'maker' then btrim(p_changes ->> 'maker') else m.maker end,
    level     = case when p_changes ? 'level' then btrim(p_changes ->> 'level') else m.level end,
    time      = case when p_changes ? 'time' then btrim(p_changes ->> 'time') else m.time end,
    total     = case when p_changes ? 'total' then nullif(btrim(coalesce(p_changes ->> 'total', '')), '')::integer else m.total end,
    lamps     = case when p_changes ? 'lamps' then (p_changes -> 'lamps')::text::json else m.lamps end,
    lamp_note = case when p_changes ? 'lamp_note' then salon._nullable_text(p_changes -> 'lamp_note') else m.lamp_note end,
    version = m.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where m.model_key = p_key and m.version = p_expected_version
  returning m.model_key, m.version, m.updated_at into res;
  if not found then
    if exists (select 1 from salon.equipment_models where model_key = p_key) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That bed model no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('key', res.model_key, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_model(text, integer, jsonb) from public, anon;
grant execute on function public.salon_update_model(text, integer, jsonb) to authenticated;

create function public.salon_add_model(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lamp_note'];
  k text;
  v jsonb;
  new_key text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'name is required' using errcode = '22023';
  end if;
  for k in select unnest(array['name', 'short', 'maker', 'level']) loop
    if not (p_values ? k) then
      raise exception '% is required', k using errcode = '22023';
    end if;
  end loop;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new model', k using errcode = '22023';
    end if;
    perform salon._check_model_value(k, v);
  end loop;
  perform pg_advisory_xact_lock(hashtext('salon_models'));
  new_key := salon._new_model_key(p_values ->> 'name');
  insert into salon.equipment_models (model_key, sort, name, short, maker, level, time, total, lamps, lamp_note, origin, updated_by, updated_at)
  values (new_key, salon._next_sort_global('equipment_models'), btrim(p_values ->> 'name'), btrim(p_values ->> 'short'), btrim(p_values ->> 'maker'),
          btrim(p_values ->> 'level'), btrim(coalesce(p_values ->> 'time', '')),
          nullif(btrim(coalesce(p_values ->> 'total', '')), '')::integer,
          coalesce((p_values -> 'lamps')::text::json, '[]'::json), salon._nullable_text(p_values -> 'lamp_note'), 'manual', (select auth.uid()), now())
  returning model_key, version, updated_at into res;
  return jsonb_build_object('key', res.model_key, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_model(jsonb) from public, anon;
grant execute on function public.salon_add_model(jsonb) to authenticated;

create function public.salon_remove_model(p_key text, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  gone text;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  -- lock the model first: a bed being added or changed to it (which holds a share lock) finishes before the count below
  perform 1 from salon.equipment_models where model_key = p_key for update;
  if found then
    select count(*) into n from salon.room_equipment e where e.model = p_key;
    if n > 0 then
      raise exception '% use% this model: remove or change % first', n || case when n = 1 then ' bed' else ' beds' end, case when n = 1 then 's' else '' end,
                      case when n = 1 then 'it' else 'them' end using errcode = '22023';
    end if;
  end if;
  delete from salon.equipment_models where model_key = p_key and version = p_expected_version returning model_key into gone;
  if gone is null then
    if exists (select 1 from salon.equipment_models where model_key = p_key) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That bed model no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('key', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_model(text, integer) from public, anon;
grant execute on function public.salon_remove_model(text, integer) to authenticated;

-- 4. History / restore / revert / restore-record / removed list know models ---------------------------------------------
-- The existing functions are redefined in place (same names, same signatures, same grants): their current bodies plus the
-- equipment_models branch. Nothing for any other table behaves differently.
create or replace function salon._editable_view(p_table text, p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_row is null then null else coalesce((
    select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb then (case
        when e.key in ('inactive', 'stand_up') then 'false'::jsonb
        -- a stored NULL stays NULL (a stored "" stays "") so a restore or revert puts back the exact value
        when (p_table = 'rooms' and e.key in ('label', 'dims', 'map_label'))
          or (p_table = 'room_equipment' and e.key in ('installed', 'mfg', 'article', 'asset'))
          or (p_table = 'salons' and e.key = 'sqft')
          or (p_table = 'equipment_models' and e.key in ('total', 'lamp_note')) then 'null'::jsonb
        else '""'::jsonb end) else e.value end)
    from (
      select r.key, r.value from jsonb_each(p_row) r
      where (p_table = 'hvac_units' and r.key = any (array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                                                         'location_note', 'mfg', 'installed', 'retired', 'retired_date']))
         or (p_table = 'salons' and r.key = any (array['brand_code', 'phone', 'address', 'sqft', 'as_of', 'sheet', 'removed_note']))
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset']))
         or (p_table = 'fixtures' and r.key = any (array['fixture_key', 'what', 'x', 'y', 'inside']))
         or (p_table = 'doors' and r.key = any (array['label', 'x', 'y', 'w', 'h']))
         or (p_table = 'legend_items' and r.key = any (array['item']))
         or (p_table = 'manual_gap_notes' and r.key = any (array['text']))
         or (p_table = 'gap_resolutions' and r.key = any (array['gap', 'note']))
         or (p_table = 'discrepancies' and r.key = any (array['status', 'resolution_note']))
         or (p_table = 'lease_documents' and r.key = any (array['file_name']))
         or (p_table = 'lease_actions' and r.key = any (array['action', 'location', 'codes', 'why', 'owner', 'due', 'status']))
         or (p_table = 'billbacks' and r.key = any (array['code', 'store', 'what', 'low', 'high', 'who', 'status', 'notes']))
         or (p_table = 'leases' and r.key = any (array['location', 'landlord', 'expires', 'options', 'notice_deadline', 'status', 'required_action', 'owner', 'center', 'landlord_full', 'share', 'term_note', 'options_note']))
         or (p_table = 'rooms' and r.key = any (array['room_id', 'x', 'y', 'w', 'h', 'level', 'label', 'dims', 'map_label', 'stand_up', 'inactive']))
         or (p_table = 'equipment_models' and r.key = any (array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lamp_note']))
      union all
      select m.rpc_key, p_row -> m.col -> m.jkey
      from salon._lease_map() m
      where p_table = 'leases' and jsonb_typeof(p_row -> m.col) = 'object' and (p_row -> m.col) ? m.jkey
      union all
      select 'tv_' || t.key as key, t.value
      from jsonb_each(case when p_table = 'salons' and jsonb_typeof(p_row -> 'tv') = 'object' then p_row -> 'tv' else '{}'::jsonb end) t
      where t.key in ('counter', 'lobby', 'note')
    ) e), '{}'::jsonb) end;
$$;
revoke all on function salon._editable_view(text, jsonb) from public, anon, authenticated;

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
  elsif p_table = 'manual_gap_notes' then
    reply := public.salon_update_gap_note(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'leases' then
    reply := public.salon_update_lease(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'lease_documents' then
    reply := public.salon_update_lease_document(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'lease_actions' then
    reply := public.salon_update_lease_action(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'billbacks' then
    reply := public.salon_update_billback(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'rooms' then
    reply := public.salon_update_room(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'legend_items' then
    reply := public.salon_update_legend_item(p_id::uuid, p_expected_version, jsonb_build_object(p_column, p_target));
  elsif p_table = 'equipment_models' then
    reply := public.salon_update_model(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  else
    reply := public.salon_update_salon(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  end if;
  perform set_config('salon.change', '', true);
  return reply;
end;
$$;
revoke all on function salon._restore_into(text, text, integer, text, jsonb, text, bigint) from public, anon, authenticated;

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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'equipment_models']) then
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
revoke all on function public.salon_restore_value(text, text, integer, text, bigint) from public, anon;
grant execute on function public.salon_restore_value(text, text, integer, text, bigint) to authenticated;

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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'equipment_models']) then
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
revoke all on function public.salon_revert_to_source(text, text, integer, text) from public, anon;
grant execute on function public.salon_revert_to_source(text, text, integer, text) to authenticated;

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
  global boolean;
  taken boolean;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'gap_resolutions', 'equipment_models']) then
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
    -- a removed bed can only come back while its model exists
    perform 1 from salon.equipment_models mm where mm.model_key = b.model for share;
    if not found then
      raise exception 'The bed model % was removed. Bring the model back first, then restore the bed.', b.model using errcode = '22023';
    end if;
    select id, level, room_id into room_row from salon.rooms where salon_code = b.salon_code and sort = b.room_sort for share;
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
  elsif p_table = 'equipment_models' then
    -- a removed bed model comes back whole (same key, imported original kept); a position taken meanwhile is not reused
    perform pg_advisory_xact_lock(hashtext('salon_models'));
    if exists (select 1 from salon.equipment_models where model_key = a.before ->> 'model_key') then
      raise exception 'That record is already back' using errcode = '22023';
    end if;
    row_j := a.before || jsonb_build_object('version', (a.before ->> 'version')::integer + 1, 'origin', 'manual', 'updated_by', (select auth.uid()), 'updated_at', now());
    if exists (select 1 from salon.equipment_models where sort = (a.before ->> 'sort')::integer) then
      row_j := row_j || jsonb_build_object('sort', salon._next_sort_global('equipment_models'));
    end if;
    perform salon.mark_change('restore', p_audit_id);
    insert into salon.equipment_models select * from jsonb_populate_record(null::salon.equipment_models, row_j)
      returning model_key as id, version, updated_at into res;
  else
    -- fixtures, doors, legend items, rooms, lease documents, lease actions, billbacks: put the removed row back
    -- as it was (same id and position, imported original kept). Actions and billbacks belong to no one salon.
    global := p_table in ('lease_actions', 'billbacks');
    sc := a.before ->> 'salon_code';
    perform pg_advisory_xact_lock(hashtext('salon_rows:' || p_table || ':' || coalesce(sc, '*')));
    if not global and not exists (select 1 from salon.salons where code = sc) then
      raise exception 'That salon no longer exists' using errcode = 'SL404';
    end if;
    if p_table = 'lease_documents' then
      if not exists (select 1 from salon.leases where salon_code = sc) then
        raise exception 'That lease no longer exists' using errcode = 'SL404';
      end if;
      if exists (select 1 from salon.lease_documents d where d.salon_code = sc and lower(btrim(d.file_name)) = lower(btrim(a.before ->> 'file_name'))) then
        raise exception 'file_name % is already listed for this lease. Rename that one first, then restore.', a.before ->> 'file_name' using errcode = '22023';
      end if;
    end if;
    if p_table = 'gap_resolutions' and exists (select 1 from salon.gap_resolutions g where g.salon_code = sc and g.gap = a.before ->> 'gap') then
      raise exception 'That finding is already marked resolved. Reopen it first, then restore.' using errcode = '22023';
    end if;
    if p_table = 'lease_actions' and exists (select 1 from salon.lease_actions x where x.n = (a.before ->> 'n')::integer) then
      raise exception 'Action % already exists. Change that one first, then restore.', a.before ->> 'n' using errcode = '22023';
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
    if global then
      execute format('select exists (select 1 from salon.%I where sort = $1)', p_table) into taken using nxt;
    else
      execute format('select exists (select 1 from salon.%I where salon_code = $1 and sort = $2)', p_table) into taken using sc, nxt;
    end if;
    if taken then
      if global then
        execute format('select coalesce(max(sort), 0) + 1 from salon.%I', p_table) into nxt;
      else
        execute format('select coalesce(max(sort), 0) + 1 from salon.%I where salon_code = $1', p_table) into nxt using sc;
      end if;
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
revoke all on function public.salon_restore_row(text, bigint) from public, anon;
grant execute on function public.salon_restore_row(text, bigint) to authenticated;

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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'gap_resolutions', 'equipment_models']) then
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
                        when 'manual_gap_notes' then d.before ->> 'text'
                        when 'gap_resolutions' then d.before ->> 'gap'
                        when 'lease_documents' then d.before ->> 'file_name'
                        when 'lease_actions' then concat_ws(' · ', 'Action ' || (d.before ->> 'n'), nullif(d.before ->> 'action', ''))
                        when 'billbacks' then concat_ws(' · ', nullif(d.before ->> 'code', ''), nullif(d.before ->> 'what', ''))
                        when 'rooms' then concat_ws(' · ', case when nullif(d.before ->> 'room_id', '') is not null then 'Rm ' || (d.before ->> 'room_id') end, nullif(d.before ->> 'label', ''), nullif(d.before ->> 'dims', ''))
                        when 'legend_items' then d.before ->> 'item'
                        when 'equipment_models' then concat_ws(' · ', d.before ->> 'name', nullif(d.before ->> 'maker', ''))
                        else concat_ws(' · ',
                               (select 'Rm ' || r.room_id from salon.rooms r where r.salon_code = p_salon_code and r.sort = (d.before ->> 'room_sort')::integer and r.room_id is not null),
                               (select m.short from salon.equipment_models m where m.model_key = d.before ->> 'model'),
                               nullif(d.before ->> 'sn', '')) end)
           order by d.id desc)
    from (
      select distinct on (a.row_id) a.*
      from app.audit_log a
      where a.table_name = p_table and a.action = 'delete' and (p_table in ('lease_actions', 'billbacks', 'equipment_models') or a.before ->> 'salon_code' = p_salon_code)
      order by a.row_id, a.id desc
    ) d
    where not exists (select 1 from salon.hvac_units u where p_table = 'hvac_units' and u.id::text = d.row_id)
      and not exists (select 1 from salon.room_equipment e where p_table = 'room_equipment' and e.id::text = d.row_id)
      and not exists (select 1 from salon.fixtures f where p_table = 'fixtures' and f.id::text = d.row_id)
      and not exists (select 1 from salon.doors o where p_table = 'doors' and o.id::text = d.row_id)
      and not exists (select 1 from salon.legend_items l where p_table = 'legend_items' and l.id::text = d.row_id)
      and not exists (select 1 from salon.rooms m where p_table = 'rooms' and m.id::text = d.row_id)
      and not exists (select 1 from salon.lease_documents q where p_table = 'lease_documents' and q.id::text = d.row_id)
      and not exists (select 1 from salon.lease_actions q where p_table = 'lease_actions' and q.id::text = d.row_id)
      and not exists (select 1 from salon.billbacks q where p_table = 'billbacks' and q.id::text = d.row_id)
      and not exists (select 1 from salon.manual_gap_notes q where p_table = 'manual_gap_notes' and q.id::text = d.row_id)
      and not exists (select 1 from salon.gap_resolutions q where p_table = 'gap_resolutions' and q.id::text = d.row_id)
      and not exists (select 1 from salon.equipment_models q where p_table = 'equipment_models' and q.model_key = d.row_id)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_removed_records(text, text) from public, anon;
grant execute on function public.salon_removed_records(text, text) to authenticated;
