-- QA fixes for the editing foundation (forward-only; the earlier migration is unchanged).
--  1. A person's delete must also stop the baseline loader (it left no trace in the rows).
--  2. The audit-skip and batch GUCs must not be usable by an end user.
--  3. Per-field validation in salon_update_hvac_unit (the pattern for later RPCs).
--  4. The closed Omaha sheet is named 'O-Q St (Closed)' in the workbook.
--  5. The RPC returns only { id, version, updated_at }, so an editor learns nothing they cannot read.
--  6. A forced load is recorded in salon.imports.
-- Note for later salon_add_* RPCs: salon.stamp_snapshot() treats origin 'import' as an
-- imported row, so they must insert with origin = 'manual'.

-- 2. Only the service-side loader (no end-user identity) may skip auditing or tag a batch.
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
begin
  if system and coalesce(current_setting('salon.bulk_load', true), '') = 'on' then
    return null;
  end if;
  insert into app.audit_log (user_id, table_name, row_id, action, before, after, batch_id)
  values ((select auth.uid()), tg_table_name,
          coalesce(keys ->> 'id', keys ->> 'code', keys ->> 'salon_code', keys ->> 'model_key', keys ->> 'n'),
          lower(tg_op),
          old_j - 'source_snapshot', new_j - 'source_snapshot',
          case when system then nullif(current_setting('salon.batch_id', true), '')::uuid end);
  return null;
end;
$$;

-- 6. Who forced a load, and that it was forced.
alter table salon.imports add column forced boolean not null default false, add column loaded_by uuid;

-- 1 + 6. Any audit row on a salon table is a person's edit or delete (bulk loads are
-- not audited), so it blocks an unforced load just like an edited row does.
create or replace function salon.load_dataset(payload json, source jsonb default '{}'::jsonb, force boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  edited boolean;
  new_import bigint;
begin
  select exists (select 1 from salon.salons where origin = 'manual' or version > 1)
      or exists (select 1 from salon.rooms where origin = 'manual' or version > 1)
      or exists (select 1 from salon.room_equipment where origin = 'manual' or version > 1)
      or exists (select 1 from salon.hvac_units where origin = 'manual' or version > 1)
      or exists (select 1 from salon.removed_beds where origin = 'manual' or version > 1)
      or exists (select 1 from salon.fixtures where origin = 'manual' or version > 1)
      or exists (select 1 from salon.doors where origin = 'manual' or version > 1)
      or exists (select 1 from salon.legend_items where origin = 'manual' or version > 1)
      or exists (select 1 from salon.leases where origin = 'manual' or version > 1)
      or exists (select 1 from salon.lease_documents where origin = 'manual' or version > 1)
      or exists (select 1 from salon.lease_actions where origin = 'manual' or version > 1)
      or exists (select 1 from salon.billbacks where origin = 'manual' or version > 1)
      or exists (select 1 from salon.equipment_models where origin = 'manual' or version > 1)
      or exists (select 1 from salon.discrepancies where origin = 'manual' or version > 1)
      or exists (select 1 from salon.manual_gap_notes)
      or exists (select 1 from app.audit_log)
    into edited;
  if edited and not force then
    raise exception 'Salon data has been edited in the Hub; refusing to overwrite it. Pass force => true to wipe it.'
      using errcode = '55000';
  end if;
  perform set_config('salon.bulk_load', 'on', true);
  truncate salon.manual_gap_notes;
  new_import := salon.load_dataset_unchecked(payload, source);
  perform set_config('salon.bulk_load', 'off', true);
  update salon.imports set forced = (edited and force), loaded_by = (select auth.uid()) where id = new_import;
  return new_import;
end;
$$;

-- 3 + 5. Validated update; returns only the new version.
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

-- 4. The workbook's closed Omaha sheet.
update salon.source_sheets set sheet_name = 'O-Q St (Closed)' where sheet_name = 'O-Q St';
