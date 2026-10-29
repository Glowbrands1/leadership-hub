-- Salon Details editing foundation (spec section 6, Phase 1). Forward-only.
--
-- Adds what editing and later imports need, without changing what the page reads:
--   * stable uuid ids on rows that were keyed only by (salon_code, sort)
--   * row metadata (version, origin, source_snapshot, updated_by, updated_at)
--   * app.audit_log with a trigger on every editable table (hub_admin reads it)
--   * config tables that replace maps hard-coded in Marissa's Python (seeded below)
--   * salon.manual_gap_notes for the hand-written gap text
--   * public.salon_update_hvac_unit(): the first write RPC (role check, version
--     check, audit); the pattern for the rest
--   * a guard on salon.load_dataset(): it refuses to wipe edited data unless forced
-- salon.build_dataset() is untouched, so the page and its tests keep working.
-- Browser roles still have no write grants anywhere; writes go through RPCs only.

-- 1. Stable ids ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors',
                           'legend_items', 'lease_documents', 'lease_actions', 'billbacks'] loop
    execute format('alter table salon.%I add column id uuid not null default gen_random_uuid()', t);
    execute format('alter table salon.%I add constraint %I unique (id)', t, t || '_id_key');
  end loop;
end
$$;

-- 2. Hand-written gap text (the extras that sit beside the computed gaps) ----
create table salon.manual_gap_notes (
  id         uuid primary key default gen_random_uuid(),
  salon_code text not null,  -- no foreign key: the baseline loader truncates salon.salons
  sort       integer not null,
  text       text not null check (length(btrim(text)) > 0),
  unique (salon_code, sort)
);

-- 3. Row metadata -------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['salons', 'rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors',
                           'legend_items', 'leases', 'lease_documents', 'lease_actions', 'billbacks',
                           'equipment_models', 'discrepancies', 'manual_gap_notes'] loop
    execute format('alter table salon.%I
      add column version         integer not null default 1,
      add column origin          text not null default ''import'' check (origin in (''import'', ''manual'')),
      add column source_snapshot jsonb,
      add column updated_by      uuid,
      add column updated_at      timestamptz', t);
  end loop;
end
$$;

-- On insert from an import, remember the row as imported. The three-way merge
-- (spec 7.2) compares against this: base = source_snapshot, ours = the row now.
create function salon.stamp_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.origin = 'import' and new.source_snapshot is null then
    new.source_snapshot := to_jsonb(new) - array['version', 'origin', 'source_snapshot', 'updated_by', 'updated_at'];
  end if;
  return new;
end;
$$;

-- 4. Audit log ----------------------------------------------------------------
create table app.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  table_name text not null,
  row_id     text,
  action     text not null check (action in ('insert', 'update', 'delete')),
  before     jsonb,
  after      jsonb,
  batch_id   uuid
);
create index audit_log_row on app.audit_log (table_name, row_id, at desc);

alter table app.audit_log enable row level security;
revoke all on app.audit_log from public, anon, authenticated;
grant select on app.audit_log to authenticated;
grant all on app.audit_log to service_role;
create policy "hub admins read the audit log" on app.audit_log
  for select to authenticated using ((select app.has_role('hub_admin')));

-- Records every change a person makes. Bulk loads (the baseline import) set
-- salon.bulk_load and are recorded in salon.imports instead of row by row.
create function salon.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_j jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  new_j jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  keys  jsonb := coalesce(new_j, old_j);
begin
  if coalesce(current_setting('salon.bulk_load', true), '') = 'on' then
    return null;
  end if;
  insert into app.audit_log (user_id, table_name, row_id, action, before, after, batch_id)
  values ((select auth.uid()), tg_table_name,
          coalesce(keys ->> 'id', keys ->> 'code', keys ->> 'salon_code', keys ->> 'model_key', keys ->> 'n'),
          lower(tg_op),
          old_j - 'source_snapshot', new_j - 'source_snapshot',
          nullif(current_setting('salon.batch_id', true), '')::uuid);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['salons', 'rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors',
                           'legend_items', 'leases', 'lease_documents', 'lease_actions', 'billbacks',
                           'equipment_models', 'discrepancies', 'manual_gap_notes'] loop
    execute format('create trigger stamp_snapshot before insert on salon.%I for each row execute function salon.stamp_snapshot()', t);
    execute format('create trigger audit after insert or update or delete on salon.%I for each row execute function salon.audit()', t);
  end loop;
end
$$;

-- 5. Config tables (admin-editable later; read-only for now) -----------------
create table salon.source_sheets (
  sheet_name       text primary key,
  salon_code       text,
  state            text,
  name             text,
  map_col_override integer,
  ignored          boolean not null default false,
  check (ignored or salon_code is not null)
);
create table salon.fill_levels (argb text primary key, level text not null);
create table salon.level_text (label text primary key, level text not null);
create table salon.fixture_codes (source_code text primary key, fixture_key text, what text);
-- Which salon a location name in the assets export ('assets') or lease master
-- ('lease', first match by sort wins) belongs to.
create table salon.location_map (
  source     text not null check (source in ('assets', 'lease')),
  location   text not null,
  salon_code text not null,
  sort       integer not null,
  primary key (source, location)
);

-- 6. Deny by default, as for the other salon tables ---------------------------
do $$
declare t text;
begin
  foreach t in array array['manual_gap_notes', 'source_sheets', 'fill_levels', 'level_text', 'fixture_codes', 'location_map'] loop
    execute format('alter table salon.%I enable row level security', t);
    execute format('revoke all on salon.%I from public, anon, authenticated', t);
    execute format('grant select on salon.%I to authenticated', t);
    execute format('grant all on salon.%I to service_role', t);
    execute format(
      'create policy "salon viewers can read" on salon.%I for select to authenticated using ((select app.has_role(''salon_viewer'')))', t);
  end loop;
end
$$;

-- 7. Write RPC pattern: public.salon_update_hvac_unit -------------------------
-- Security definer (no write grants exist), so it checks the role itself. A stale
-- expected version is a conflict (SL409), an unknown id is SL404; nothing is
-- partly applied. The audit trigger records who changed what.
create function public.salon_update_hvac_unit(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                          'location_note', 'mfg', 'installed', 'retired', 'retired_date'];
  k   text;
  row salon.hvac_units;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_changes) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
  end loop;

  update salon.hvac_units u set
    tag           = case when p_changes ? 'tag' then p_changes ->> 'tag' else u.tag end,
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
  returning * into row;

  if not found then
    if exists (select 1 from salon.hvac_units where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That HVAC unit no longer exists' using errcode = 'SL404';
  end if;
  return to_jsonb(row) - 'source_snapshot';
end;
$$;

revoke all on function public.salon_update_hvac_unit(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_hvac_unit(uuid, integer, jsonb) to authenticated;

-- 8. Make the baseline loader safe ---------------------------------------------
-- The old loader truncates everything. Keep it for the one-time baseline load, but
-- refuse when anyone has edited data (or a newer version exists) unless forced.
alter function salon.load_dataset(json, jsonb) rename to load_dataset_unchecked;
revoke all on function salon.load_dataset_unchecked(json, jsonb) from public, anon, authenticated, service_role;

create function salon.load_dataset(payload json, source jsonb default '{}'::jsonb, force boolean default false)
returns bigint
language plpgsql
security definer  -- runs the (now private) unchecked loader, so only this guarded path is reachable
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
    into edited;
  if edited and not force then
    raise exception 'Salon data has been edited in the Hub; refusing to overwrite it. Pass force => true to wipe it.'
      using errcode = '55000';
  end if;
  perform set_config('salon.bulk_load', 'on', true);
  truncate salon.manual_gap_notes;
  new_import := salon.load_dataset_unchecked(payload, source);
  perform set_config('salon.bulk_load', 'off', true);
  return new_import;
end;
$$;

revoke all on function salon.load_dataset(json, jsonb, boolean) from public, anon, authenticated;
grant execute on function salon.load_dataset(json, jsonb, boolean) to service_role;

-- 9. Seed the maps that were hard-coded in tools/salon-import/build/*.py -------
-- Configuration only (sheet names, colour codes, location names): no salon data.
insert into salon.source_sheets (sheet_name, salon_code, state, name, map_col_override, ignored) values
  ('KS - LAW', 'KS-LAW', 'Kansas', 'Lawrence', null, false),
  ('KS - MAN', 'KS-MAN', 'Kansas', 'Manhattan', null, false),
  ('KS - OP', 'KS-OP', 'Kansas', 'Overland Park', null, false),
  ('KS - SHA', 'KS-SHA', 'Kansas', 'Shawnee', null, false),
  ('MO - LIB', 'MO-LIB', 'Missouri', 'Liberty', null, false),
  ('MO - StJoe', 'MO-STJ', 'Missouri', 'St. Joseph', 12, false),
  ('MO-Wornall', 'MO-WOR', 'Missouri', 'Wornall', 7, false),
  ('NE - GI', 'NE-GI', 'Nebraska', 'Grand Island', null, false),
  ('NE - KEARNEY', 'NE-KEA', 'Nebraska', 'Kearney', null, false),
  ('NE - L27', 'NE-L27', 'Nebraska', 'Lincoln · 27th', null, false),
  ('NE - L-O', 'NE-LO', 'Nebraska', 'Lincoln · O St', 8, false),
  ('NE - L-PL', 'NE-LPL', 'Nebraska', 'Lincoln · Pine Lake', null, false),
  ('NE - O-C', 'NE-OC', 'Nebraska', 'Omaha · Center', null, false),
  ('NE - O-M', 'NE-OM', 'Nebraska', 'Omaha · Maple', 8, false),
  ('NE - O-P', 'NE-OP', 'Nebraska', 'Omaha · Pacific', null, false),
  ('Crunch', null, null, null, null, true),
  ('KS - OLA', null, null, null, null, true),
  ('O-Q St', null, null, null, null, true),
  ('OLD WORNALL!', null, null, null, null, true);

insert into salon.fill_levels (argb, level) values
  ('FFFF0000', 'l4'),
  ('FFFFFF00', 'l3'),
  ('FF99CC00', 'l2'),
  ('FF93C47D', 'l2'),
  ('FF00FF00', 'l2'),
  ('FF00CCFF', 'l1'),
  ('FF00FFFF', 'l1'),
  ('FFFF9900', 'spa'),
  ('THEME', 'spa');

insert into salon.level_text (label, level) values
  ('Lvl 4', 'l4'),
  ('Lvl4', 'l4'),
  ('VPRO', 'vpro'),
  ('Lvl 3', 'l3'),
  ('Lvl 2', 'l2'),
  ('Lvl 1', 'l1'),
  ('Spa', 'spa'),
  ('Lvl (SPA)', 'spa');

insert into salon.fixture_codes (source_code, fixture_key, what) values
  ('X', 'EX', 'Exit sign'),
  ('EX', 'EX', 'Exit sign'),
  ('F', 'F', 'Fire extinguisher'),
  ('FE', 'F', 'Fire extinguisher'),
  ('T', 'T', 'Thermostat'),
  ('E', 'E', 'Emergency light'),
  ('S', 'S', 'Security keypad'),
  ('SF', 'SF', 'Sophos firewall'),
  ('SW', 'SW', 'Switch'),
  ('TS', 'TS', 'Thermostat'),
  ('TV', 'TV', 'TV'),
  ('M', 'M', 'Modem'),
  ('R', 'R', 'Router'),
  ('OD', 'OD', 'Omada device'),
  ('AP', 'AP', 'Access point'),
  ('SWIT', 'SWIT', '20-port switch'),
  ('SWT', 'SWIT', '20-port switch'),
  ('MW', 'mw', 'Main water shut-off'),
  ('P', 'P', 'Police button'),
  ('D/F', 'd/f', 'Drinking fountain'),
  ('T/S', 'T', 'Thermostat'),
  ('S/P', 'S', 'Security keypad'),
  ('L', 'L', 'Lock box'),
  ('TTT', 'T3', null),
  ('EF', 'EF', null),
  ('ET', 'ET', null),
  ('OK', null, null);

insert into salon.location_map (source, location, salon_code, sort) values
  ('assets', 'NE Grand Island', 'NE-GI', 1),
  ('assets', 'KC Wornall', 'MO-WOR', 2),
  ('assets', 'MO St. Joseph', 'MO-STJ', 3),
  ('assets', 'NE Omaha Center', 'NE-OC', 4),
  ('assets', 'NE Lincoln 27th St', 'NE-L27', 5),
  ('assets', 'KC Liberty', 'MO-LIB', 6),
  ('assets', 'KS Lawrence', 'KS-LAW', 7),
  ('assets', 'NE Omaha Pacific', 'NE-OP', 8),
  ('assets', 'NE Kearney', 'NE-KEA', 9),
  ('assets', 'KS Shawnee', 'KS-SHA', 10),
  ('assets', 'NE Omaha Maple', 'NE-OM', 11),
  ('assets', 'NE Lincoln Pine Lake', 'NE-LPL', 12),
  ('assets', 'KS Overland Park', 'KS-OP', 13),
  ('assets', 'KS Manhattan', 'KS-MAN', 14),
  ('assets', 'NE Lincoln O Street', 'NE-LO', 15),
  ('lease', 'Grand Island', 'NE-GI', 1),
  ('lease', 'Kearney', 'NE-KEA', 2),
  ('lease', 'Lawrence', 'KS-LAW', 3),
  ('lease', 'Liberty', 'MO-LIB', 4),
  ('lease', 'Lincoln 27th', 'NE-L27', 5),
  ('lease', 'Lincoln 6900', 'NE-LO', 6),
  ('lease', 'Meridian Park', 'NE-LO', 7),
  ('lease', 'Lincoln Pine Lake', 'NE-LPL', 8),
  ('lease', 'Pine Lake', 'NE-LPL', 9),
  ('lease', 'Manhattan', 'KS-MAN', 10),
  ('lease', 'Omaha Center', 'NE-OC', 11),
  ('lease', 'Harvey Oaks', 'NE-OC', 12),
  ('lease', 'Omaha Maple', 'NE-OM', 13),
  ('lease', 'Eagle Run', 'NE-OM', 14),
  ('lease', 'Omaha Pacific', 'NE-OP', 15),
  ('lease', 'Pacific', 'NE-OP', 16),
  ('lease', 'Aksarben', 'NE-OP', 17),
  ('lease', 'Overland Park', 'KS-OP', 18),
  ('lease', 'Shawnee', 'KS-SHA', 19),
  ('lease', 'St. Joe', 'MO-STJ', 20),
  ('lease', 'St. Joseph', 'MO-STJ', 21),
  ('lease', 'Wornall', 'MO-WOR', 22);
