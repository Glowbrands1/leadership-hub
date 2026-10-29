-- Phase 2c-2: history and restore (spec 8.5). The Hub is the master; old files are
-- history. Edits never destroy anything and people can go back. Forward-only.
--
--  1. app.audit_log is append-only for every role, service_role included.
--  2. The audit row says what kind of change it was (edit / restore / revert), set by
--     our own functions and signed so a user cannot forge it with a custom setting.
--     (Whether a row is audited at all never depends on any setting a user can set.)
--  3. Deleting a record keeps its full before-image, source_snapshot included.
--  4. public.salon_history(table, row_id): who/when/old/new per field, editors only.
--  5. public.salon_restore_value / salon_revert_to_source: a restore is a NEW edit
--     through the same update function (role, expected version, validation, audit).
--  6. HVAC units can be added, removed and brought back with the same id and position:
--     salon_add_hvac_unit, salon_remove_hvac_unit, salon_restore_row,
--     salon_removed_records. Later row families plug into the same history/restore.

-- 1 + 2. Append-only log, with a kind and the entry a restore came from ----------
alter table app.audit_log
  add column kind text not null default 'edit' check (kind in ('edit', 'restore', 'revert')),
  add column restored_from bigint;

create function app.audit_log_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log is append-only' using errcode = '55000';
end;
$$;

create trigger audit_log_no_update_delete before update or delete on app.audit_log
  for each row execute function app.audit_log_append_only();
create trigger audit_log_no_truncate before truncate on app.audit_log
  for each statement execute function app.audit_log_append_only();
revoke update, delete, truncate on app.audit_log from service_role;
revoke execute on function app.audit_log_append_only() from public, anon, authenticated;

-- A secret nobody can read: our functions sign the change kind with it.
create table app.audit_secret (
  only_row boolean primary key default true check (only_row),
  secret   text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into app.audit_secret default values;
alter table app.audit_secret enable row level security;
revoke all on app.audit_secret from public, anon, authenticated, service_role;

-- Called only by the functions below. Valid for this transaction only.
create function salon.mark_change(p_kind text, p_ref bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx text := txid_current()::text;
  sig text;
begin
  select encode(sha256(convert_to(s.secret || '|' || p_kind || '|' || coalesce(p_ref::text, '') || '|' || tx, 'UTF8')), 'hex') into sig
  from app.audit_secret s;
  perform set_config('salon.change', jsonb_build_object('kind', p_kind, 'ref', p_ref, 'tx', tx, 'sig', sig)::text, true);
end;
$$;
revoke all on function salon.mark_change(text, bigint) from public, anon, authenticated, service_role;

create or replace function salon.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_j jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  new_j jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  keys  jsonb := coalesce(new_j, old_j);
  system boolean := (select auth.uid()) is null;
  raw   text := nullif(current_setting('salon.change', true), '');
  mark  jsonb;
  want  text;
  k     text := 'edit';
  ref   bigint;
begin
  if system and coalesce(current_setting('salon.bulk_load', true), '') = 'on' then
    return null;
  end if;
  -- Trust the kind only if our own function signed it in this very transaction.
  if raw is not null then
    begin
      mark := raw::jsonb;
      select encode(sha256(convert_to(s.secret || '|' || (mark ->> 'kind') || '|' || coalesce(mark ->> 'ref', '') || '|' || (mark ->> 'tx'), 'UTF8')), 'hex')
        into want from app.audit_secret s;
      if mark ->> 'sig' = want and mark ->> 'tx' = txid_current()::text and mark ->> 'kind' in ('restore', 'revert') then
        k := mark ->> 'kind';
        ref := (mark ->> 'ref')::bigint;
      end if;
    exception when others then
      k := 'edit';
      ref := null;
    end;
  end if;
  insert into app.audit_log (user_id, table_name, row_id, action, before, after, batch_id, kind, restored_from)
  values ((select auth.uid()), tg_table_name,
          coalesce(keys ->> 'id', keys ->> 'code', keys ->> 'salon_code', keys ->> 'model_key', keys ->> 'n'),
          lower(tg_op),
          -- a removed record keeps everything, its imported original included, so it can come back whole
          case when tg_op = 'DELETE' then old_j else old_j - 'source_snapshot' end,
          new_j - 'source_snapshot',
          case when system then nullif(current_setting('salon.batch_id', true), '')::uuid end,
          k, ref);
  return null;
end;
$$;

-- 3 (shared rules). One place for the HVAC value rules, used by update and add. --
create function salon._check_hvac_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k = 'tons' then
    if not (jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric >= 0 or v = '""'::jsonb) then
      raise exception 'tons must be a number or blank' using errcode = '22023';
    end if;
  elsif k = 'retired' then
    if jsonb_typeof(v) <> 'boolean' then
      raise exception 'retired must be true or false' using errcode = '22023';
    end if;
  else
    if jsonb_typeof(v) <> 'string' then
      raise exception '% must be text', k using errcode = '22023';
    end if;
    if k = 'tag' and btrim(v #>> '{}') = '' then
      raise exception 'tag cannot be blank' using errcode = '22023';
    end if;
    if k = 'mfg' and (v #>> '{}') <> '' and (v #>> '{}') !~ '^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$' then
      raise exception 'mfg must look like "Mar 2019" or be blank' using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_hvac_value(text, jsonb) from public, anon;
grant execute on function salon._check_hvac_value(text, jsonb) to authenticated;

-- Same behaviour and messages as before, now sharing the rules above.
create or replace function public.salon_update_hvac_unit(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                          'location_note', 'mfg', 'installed', 'retired', 'retired_date'];
  k   text;
  v   jsonb;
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
    perform salon._check_hvac_value(k, v);
  end loop;

  update salon.hvac_units u set
    tag           = case when p_changes ? 'tag' then btrim(p_changes ->> 'tag') else u.tag end,
    pos           = case when p_changes ? 'pos' then p_changes ->> 'pos' else u.pos end,
    make          = case when p_changes ? 'make' then p_changes ->> 'make' else u.make end,
    model         = case when p_changes ? 'model' then p_changes ->> 'model' else u.model end,
    tons          = case when p_changes ? 'tons' then (p_changes -> 'tons')::json else u.tons end,
    style         = case when p_changes ? 'style' then p_changes ->> 'style' else u.style end,
    sn            = case when p_changes ? 'sn' then p_changes ->> 'sn' else u.sn end,
    type          = case when p_changes ? 'type' then p_changes ->> 'type' else u.type end,
    duct          = case when p_changes ? 'duct' then p_changes ->> 'duct' else u.duct end,
    fuel          = case when p_changes ? 'fuel' then p_changes ->> 'fuel' else u.fuel end,
    location_note = case when p_changes ? 'location_note' then p_changes ->> 'location_note' else u.location_note end,
    mfg           = case when p_changes ? 'mfg' then p_changes ->> 'mfg' else u.mfg end,
    installed     = case when p_changes ? 'installed' then p_changes ->> 'installed' else u.installed end,
    retired       = case when p_changes ? 'retired' then (p_changes ->> 'retired')::boolean else u.retired end,
    retired_date  = case when p_changes ? 'retired_date' then p_changes ->> 'retired_date' else u.retired_date end,
    version       = u.version + 1,
    origin        = 'manual',
    updated_by    = (select auth.uid()),
    updated_at    = now()
  where u.id = p_id and u.version = p_expected_version
  returning u.id, u.version, u.updated_at into res;

  if not found then
    if exists (select 1 from salon.hvac_units where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That HVAC unit no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;

-- 4. History ------------------------------------------------------------------
-- A row's editable fields under the names the edit functions use (salons: the tv object
-- is split into tv_counter / tv_lobby / tv_note). Nulls become '' like the edit functions.
create function salon._editable_view(p_table text, p_row jsonb)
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
      union all
      select 'tv_' || t.key as key, t.value
      from jsonb_each(case when p_table = 'salons' and jsonb_typeof(p_row -> 'tv') = 'object' then p_row -> 'tv' else '{}'::jsonb end) t
      where t.key in ('counter', 'lobby', 'note')
    ) e), '{}'::jsonb) end;
$$;
revoke all on function salon._editable_view(text, jsonb) from public, anon;
grant execute on function salon._editable_view(text, jsonb) to authenticated;

create function salon._row_key_sql(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table when 'salons' then 'code' else 'id::text' end;
$$;

create function public.salon_history(p_table text, p_row_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  editable text[] := array['salons', 'rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors', 'legend_items',
                           'leases', 'lease_documents', 'lease_actions', 'billbacks', 'equipment_models', 'discrepancies', 'manual_gap_notes'];
  entries jsonb;
  src jsonb := null;
begin
  if not ((select app.has_role('salon_editor')) and (select app.has_role('salon_viewer'))) then
    raise exception 'Not authorized to read Salon history' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (editable) then
    raise exception 'History is not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  if p_row_id is null or length(p_row_id) > 80 then
    raise exception 'row id is not valid' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(x.entry order by x.id desc), '[]'::jsonb) into entries
  from (
    select a.id,
           jsonb_build_object(
             'id', a.id,
             'at', a.at,
             'by', (select p.display_name from app.profiles p where p.user_id = a.user_id),
             'action', a.action,
             'source', case when a.user_id is null then 'import' when a.kind = 'edit' then 'edit' else 'restore' end,
             'kind', a.kind,
             'changes', c.changes) as entry
    from app.audit_log a
    cross join lateral (
      select salon._editable_view(p_table, a.before) as vb, salon._editable_view(p_table, a.after) as va
    ) v
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('column', k.k, 'before', v.vb -> k.k, 'after', v.va -> k.k) order by k.k), '[]'::jsonb) as changes
      from (select jk as k from jsonb_object_keys(coalesce(v.va, '{}'::jsonb) || coalesce(v.vb, '{}'::jsonb)) jk) k
      where (v.vb -> k.k) is distinct from (v.va -> k.k)
    ) c
    where a.table_name = p_table and a.row_id = p_row_id and c.changes <> '[]'::jsonb
  ) x;

  begin
    execute format('select salon._editable_view($1, source_snapshot) from salon.%I where %s = $2', p_table, salon._row_key_sql(p_table))
      into src using p_table, p_row_id;
  exception when others then
    src := null;
  end;
  return jsonb_build_object('entries', entries, 'source', src);
end;
$$;
revoke all on function public.salon_history(text, text) from public, anon;
grant execute on function public.salon_history(text, text) to authenticated;

-- 5. Restore a value / revert to the imported value, as new edits -------------------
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
  else
    reply := public.salon_update_salon(p_id, p_expected_version, jsonb_build_object(p_column, p_target));
  end if;
  perform set_config('salon.change', '', true);
  return reply;
end;
$$;
revoke all on function salon._restore_into(text, text, integer, text, jsonb, text, bigint) from public, anon, authenticated;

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
  if p_table is null or p_table <> all (array['hvac_units', 'salons']) then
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

create function public.salon_revert_to_source(p_table text, p_id text, p_expected_version integer, p_column text)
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons']) then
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

-- 6. HVAC units: add, remove, bring back --------------------------------------------
create function public.salon_add_hvac_unit(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['tag', 'pos', 'make', 'model', 'tons', 'sn', 'type', 'duct', 'fuel', 'location_note', 'mfg', 'installed'];
  k   text;
  v   jsonb;
  nxt integer;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'tag') then
    raise exception 'tag cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new unit', k using errcode = '22023';
    end if;
    perform salon._check_hvac_value(k, v);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_add_hvac_unit:' || p_code));
  if exists (select 1 from salon.hvac_units u where u.salon_code = p_code and u.tag = btrim(p_values ->> 'tag')) then
    raise exception 'tag % is already used at this salon', btrim(p_values ->> 'tag') using errcode = '22023';
  end if;
  -- Never reuse a position a removed unit had, so a removed unit can always come back to its place.
  select greatest(
           coalesce((select max(u.sort) from salon.hvac_units u where u.salon_code = p_code), 0),
           coalesce((select max((a.before ->> 'sort')::integer) from app.audit_log a
                      where a.table_name = 'hvac_units' and a.action = 'delete' and a.before ->> 'salon_code' = p_code), 0)) + 1
    into nxt;
  insert into salon.hvac_units (salon_code, sort, tag, pos, make, model, tons, style, sn, type, duct, fuel, location_note, mfg, age,
                                installed, retired, retired_date, origin, updated_by, updated_at)
  values (p_code, nxt, btrim(p_values ->> 'tag'), coalesce(p_values ->> 'pos', ''), coalesce(p_values ->> 'make', ''),
          coalesce(p_values ->> 'model', ''), coalesce((p_values -> 'tons')::json, '""'::json), '', coalesce(p_values ->> 'sn', ''),
          coalesce(p_values ->> 'type', ''), coalesce(p_values ->> 'duct', ''), coalesce(p_values ->> 'fuel', ''),
          coalesce(p_values ->> 'location_note', ''), coalesce(p_values ->> 'mfg', ''), null, coalesce(p_values ->> 'installed', ''),
          false, '', 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_hvac_unit(text, jsonb) from public, anon;
grant execute on function public.salon_add_hvac_unit(text, jsonb) to authenticated;

create function public.salon_remove_hvac_unit(p_id uuid, p_expected_version integer)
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
  delete from salon.hvac_units where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.hvac_units where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That HVAC unit no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_hvac_unit(uuid, integer) from public, anon;
grant execute on function public.salon_remove_hvac_unit(uuid, integer) to authenticated;

create function public.salon_restore_row(p_table text, p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  r salon.hvac_units;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> 'hvac_units' then
    raise exception 'Restoring records is not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  select * into a from app.audit_log where id = p_audit_id and table_name = p_table and action = 'delete';
  if not found then
    raise exception 'That history entry is not a removed record' using errcode = '22023';
  end if;
  r := jsonb_populate_record(null::salon.hvac_units, a.before);
  perform pg_advisory_xact_lock(hashtext('salon_add_hvac_unit:' || r.salon_code));
  if exists (select 1 from salon.hvac_units where id = r.id) then
    raise exception 'That record is already back' using errcode = '22023';
  end if;
  if not exists (select 1 from salon.salons where code = r.salon_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  -- Same position; only if something else has taken it (a reload) does it go to the end.
  if exists (select 1 from salon.hvac_units where salon_code = r.salon_code and sort = r.sort) then
    select coalesce(max(sort), 0) + 1 into r.sort from salon.hvac_units where salon_code = r.salon_code;
  end if;
  perform salon.mark_change('restore', p_audit_id);
  insert into salon.hvac_units (salon_code, sort, tag, pos, make, model, tons, style, sn, type, duct, fuel, location_note, mfg, age,
                                installed, retired, retired_date, id, version, origin, source_snapshot, updated_by, updated_at)
  values (r.salon_code, r.sort, r.tag, r.pos, r.make, r.model, r.tons, r.style, r.sn, r.type, r.duct, r.fuel, r.location_note, r.mfg,
          r.age, r.installed, r.retired, r.retired_date, r.id, r.version + 1, 'manual', r.source_snapshot, (select auth.uid()), now())
  returning id, version, updated_at into res;
  perform set_config('salon.change', '', true);
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_restore_row(text, bigint) from public, anon;
grant execute on function public.salon_restore_row(text, bigint) to authenticated;

-- Removed records of one salon that can be brought back (the latest removal of each).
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
  if p_table is null or p_table <> 'hvac_units' then
    raise exception 'Removed records are not available for %', coalesce(p_table, '(none)') using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'audit_id', d.id, 'row_id', d.row_id, 'at', d.at,
             'by', (select p.display_name from app.profiles p where p.user_id = d.user_id),
             'label', concat_ws(' · ', nullif(d.before ->> 'pos', ''), nullif(d.before ->> 'tag', ''), nullif(d.before ->> 'make', '')))
           order by d.id desc)
    from (
      select distinct on (a.row_id) a.*
      from app.audit_log a
      where a.table_name = 'hvac_units' and a.action = 'delete' and a.before ->> 'salon_code' = p_salon_code
      order by a.row_id, a.id desc
    ) d
    where not exists (select 1 from salon.hvac_units u where u.id::text = d.row_id)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_removed_records(text, text) from public, anon;
grant execute on function public.salon_removed_records(text, text) to authenticated;
