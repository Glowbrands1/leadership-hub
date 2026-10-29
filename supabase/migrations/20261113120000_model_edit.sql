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
-- The existing functions keep doing everything they did (they are renamed and called); models are added in front.
alter function salon._editable_view(text, jsonb) rename to _editable_view_v1;
create function salon._editable_view(p_table text, p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_table is distinct from 'equipment_models' then salon._editable_view_v1(p_table, p_row)
    when p_row is null then null
    else coalesce((
      -- a stored NULL stays NULL for the fields that may be empty (total, lamp note), so a restore puts back the exact value
      select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb and e.key not in ('total', 'lamp_note') then '""'::jsonb else e.value end)
      from jsonb_each(p_row) e where e.key = any (array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lamp_note'])), '{}'::jsonb)
  end;
$$;
revoke all on function salon._editable_view(text, jsonb) from public, anon, authenticated;
revoke all on function salon._editable_view_v1(text, jsonb) from public, anon, authenticated;

alter function salon._restore_into(text, text, integer, text, jsonb, text, bigint) rename to _restore_into_v1;
create function salon._restore_into(p_table text, p_id text, p_expected_version integer, p_column text, p_target jsonb, p_kind text, p_ref bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur jsonb;
  reply jsonb;
begin
  if p_table is distinct from 'equipment_models' then
    return salon._restore_into_v1(p_table, p_id, p_expected_version, p_column, p_target, p_kind, p_ref);
  end if;
  select to_jsonb(m) into cur from salon.equipment_models m where m.model_key = p_id;
  if cur is null then
    raise exception 'That record no longer exists' using errcode = 'SL404';
  end if;
  if (salon._editable_view(p_table, cur) -> p_column) is not distinct from p_target then
    raise exception 'That value is already in place' using errcode = '22023';
  end if;
  perform salon.mark_change(p_kind, p_ref);
  reply := public.salon_update_model(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  perform set_config('salon.change', '', true);
  return reply;
end;
$$;
revoke all on function salon._restore_into(text, text, integer, text, jsonb, text, bigint) from public, anon, authenticated;
revoke all on function salon._restore_into_v1(text, text, integer, text, jsonb, text, bigint) from public, anon, authenticated;

alter function public.salon_restore_value(text, text, integer, text, bigint) rename to salon_restore_value_v1;
alter function public.salon_restore_value_v1(text, text, integer, text, bigint) set schema salon;
revoke all on function salon.salon_restore_value_v1(text, text, integer, text, bigint) from public, anon, authenticated;
create function public.salon_restore_value(p_table text, p_id text, p_expected_version integer, p_column text, p_audit_id bigint)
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
  if p_table is distinct from 'equipment_models' then
    return salon.salon_restore_value_v1(p_table, p_id, p_expected_version, p_column, p_audit_id);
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

alter function public.salon_revert_to_source(text, text, integer, text) rename to salon_revert_to_source_v1;
alter function public.salon_revert_to_source_v1(text, text, integer, text) set schema salon;
revoke all on function salon.salon_revert_to_source_v1(text, text, integer, text) from public, anon, authenticated;
create function public.salon_revert_to_source(p_table text, p_id text, p_expected_version integer, p_column text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  snap jsonb;
  sv jsonb;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is distinct from 'equipment_models' then
    return salon.salon_revert_to_source_v1(p_table, p_id, p_expected_version, p_column);
  end if;
  select m.source_snapshot into snap from salon.equipment_models m where m.model_key = p_id;
  if not found then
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

alter function public.salon_restore_row(text, bigint) rename to salon_restore_row_v1;
alter function public.salon_restore_row_v1(text, bigint) set schema salon;
revoke all on function salon.salon_restore_row_v1(text, bigint) from public, anon, authenticated;
create function public.salon_restore_row(p_table text, p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  row_j jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table = 'room_equipment' then
    -- a removed bed can only come back while its model exists
    select * into a from app.audit_log where id = p_audit_id and table_name = p_table and action = 'delete';
    if found then
      perform 1 from salon.equipment_models m where m.model_key = a.before ->> 'model' for share;
      if not found then
        raise exception 'The bed model % was removed. Bring the model back first, then restore the bed.', a.before ->> 'model' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_table is distinct from 'equipment_models' then
    return salon.salon_restore_row_v1(p_table, p_audit_id);
  end if;
  select * into a from app.audit_log where id = p_audit_id and table_name = p_table and action = 'delete';
  if not found then
    raise exception 'That history entry is not a removed record' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_models'));
  if exists (select 1 from salon.equipment_models where model_key = a.before ->> 'model_key') then
    raise exception 'That record is already back' using errcode = '22023';
  end if;
  -- the model comes back as it was, imported original included; a position someone else took in the meantime is not reused
  row_j := a.before || jsonb_build_object('version', (a.before ->> 'version')::integer + 1, 'origin', 'manual', 'updated_by', (select auth.uid()), 'updated_at', now());
  if exists (select 1 from salon.equipment_models where sort = (a.before ->> 'sort')::integer) then
    row_j := row_j || jsonb_build_object('sort', salon._next_sort_global('equipment_models'));
  end if;
  perform salon.mark_change('restore', p_audit_id);
  insert into salon.equipment_models select * from jsonb_populate_record(null::salon.equipment_models, row_j)
  returning model_key, version, updated_at into res;
  perform set_config('salon.change', '', true);
  return jsonb_build_object('key', res.model_key, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_restore_row(text, bigint) from public, anon;
grant execute on function public.salon_restore_row(text, bigint) to authenticated;

alter function public.salon_removed_records(text, text) rename to salon_removed_records_v1;
alter function public.salon_removed_records_v1(text, text) set schema salon;
revoke all on function salon.salon_removed_records_v1(text, text) from public, anon, authenticated;
create function public.salon_removed_records(p_table text, p_salon_code text)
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
  if p_table is distinct from 'equipment_models' then
    return salon.salon_removed_records_v1(p_table, p_salon_code);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('audit_id', d.id, 'row_id', d.row_id, 'at', d.at,
                                        'by', (select p.display_name from app.profiles p where p.user_id = d.user_id),
                                        'label', concat_ws(' · ', d.before ->> 'name', nullif(d.before ->> 'maker', '')))
                     order by d.id desc)
    from (
      select distinct on (a.row_id) a.*
      from app.audit_log a
      where a.table_name = 'equipment_models' and a.action = 'delete'
      order by a.row_id, a.id desc
    ) d
    where not exists (select 1 from salon.equipment_models m where m.model_key = d.row_id)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_removed_records(text, text) from public, anon;
grant execute on function public.salon_removed_records(text, text) to authenticated;
