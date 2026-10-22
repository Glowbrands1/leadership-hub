-- Salon Details data, migrated from Marissa's published page and the ZIP baseline.
--
-- Lives in its own schema, which is not exposed through the Data API: people read it
-- only through public.salon_dataset() (next migration). Every table also has Row
-- Level Security that admits only signed-in holders of salon_viewer (or hub_admin),
-- so the data stays closed even if the schema is exposed later. Nobody has write
-- policies: changes come only from the import (service role) until editing is built.
--
-- `sort` columns keep the source order, which the page depends on. Nested values
-- that the page reads as a block (TV counts, fixture counts, lease terms, lamp
-- lists, the ZIP baseline copy of a room) are stored as json, which keeps their text
-- and key order exactly.

create schema if not exists salon;
revoke all on schema salon from public;
grant usage on schema salon to authenticated, service_role;

-- History of imports: what was loaded, from which audited sources, and when.
create table salon.imports (
  id                    bigint generated always as identity primary key,
  imported_at           timestamptz not null default now(),
  dataset_sha256        text not null,
  live_sha256           text,
  live_version          text,
  live_published_approx text,
  baseline_sha256       text,
  baseline_packaged     text,
  counts                jsonb not null
);

-- The current dataset's provenance (HUB block and lease-workbook details). One row.
create table salon.dataset_meta (
  singleton    boolean primary key default true check (singleton),
  import_id    bigint not null references salon.imports (id),
  generated_at text not null,
  live         json not null,
  baseline     json not null,
  differences  json not null,
  lease_source text not null,
  lease_folder text not null
);

create table salon.equipment_models (
  model_key text primary key,
  sort      integer not null unique,
  name      text not null,
  short     text not null,
  maker     text not null,
  level     text not null,
  time      text not null,
  total     integer,
  lamps     json not null,
  lamp_note text
);

create table salon.salons (
  code           text primary key,
  sort           integer not null unique,
  state          text not null,
  name           text not null,
  brand_code     text not null,
  phone          text not null,
  address        text not null,
  as_of          text not null,
  sqft           text,
  sheet          text not null,
  removed_note   text not null,
  tv             json not null,
  fix_counts     json not null,
  baseline_gaps  json,
  lease_min_tons json
);

-- Floor-plan rooms and support spaces. room_id is blank for unnumbered spaces.
-- baseline holds the ZIP's version of a room where the live page differs from it.
create table salon.rooms (
  salon_code    text not null references salon.salons (code) on delete cascade,
  sort          integer not null,
  room_id       text,
  x             numeric not null,
  y             numeric not null,
  w             numeric not null,
  h             numeric not null,
  level         text not null,
  label         text,
  equip_present boolean not null,
  inactive      boolean,
  stand_up      boolean,
  dims          text,
  map_label     text,
  baseline      json,
  primary key (salon_code, sort),
  unique (salon_code, room_id)
);

create table salon.room_equipment (
  salon_code text not null,
  room_sort  integer not null,
  sort       integer not null,
  model      text not null references salon.equipment_models (model_key),
  sn         text not null,
  time       text not null,
  variant    text not null,
  notes      json not null,
  installed  text,
  mfg        text,
  article    text,
  primary key (salon_code, room_sort, sort),
  foreign key (salon_code, room_sort) references salon.rooms (salon_code, sort) on delete cascade
);

create table salon.hvac_units (
  salon_code    text not null references salon.salons (code) on delete cascade,
  sort          integer not null,
  tag           text not null,
  pos           text not null,
  make          text not null,
  model         text not null,
  tons          json not null,
  style         text not null,
  sn            text not null,
  type          text not null,
  duct          text not null,
  fuel          text not null,
  location_note text not null,
  mfg           text not null,
  age           integer,
  installed     text not null,
  retired       boolean not null,
  retired_date  text not null,
  primary key (salon_code, sort)
);

create table salon.removed_beds (
  salon_code text not null references salon.salons (code) on delete cascade,
  sort       integer not null,
  rm         text not null,
  sn         text not null,
  note       text not null,
  level      text not null,
  primary key (salon_code, sort)
);

create table salon.fixtures (
  salon_code  text not null references salon.salons (code) on delete cascade,
  sort        integer not null,
  fixture_key text not null,
  what        text not null,
  x           numeric not null,
  y           numeric not null,
  inside      boolean not null,
  primary key (salon_code, sort)
);

create table salon.doors (
  salon_code text not null references salon.salons (code) on delete cascade,
  sort       integer not null,
  label      text not null,
  x          numeric not null,
  y          numeric not null,
  w          numeric not null,
  h          numeric not null,
  primary key (salon_code, sort)
);

create table salon.legend_items (
  salon_code text not null references salon.salons (code) on delete cascade,
  sort       integer not null,
  item       text not null,
  primary key (salon_code, sort)
);

-- The "data gaps" list shown on each salon's Gaps tab.
create table salon.data_gaps (
  salon_code text not null references salon.salons (code) on delete cascade,
  sort       integer not null,
  item       text not null,
  primary key (salon_code, sort)
);

create table salon.leases (
  salon_code      text primary key references salon.salons (code) on delete cascade,
  sort            integer not null unique,
  location        text not null,
  landlord        text not null,
  expires         text not null,
  options         text not null,
  notice_deadline text not null,
  status          text not null,
  required_action text not null,
  owner           text not null,
  center          text not null,
  landlord_full   text not null,
  hvac_lease      json not null,
  share           text not null,
  term_note       text not null,
  options_note    text not null,
  cam             json not null,
  directory       json not null,
  service         json not null,
  quick           json not null
);

-- File names only. The documents themselves are not uploaded yet.
create table salon.lease_documents (
  salon_code text not null references salon.leases (salon_code) on delete cascade,
  sort       integer not null,
  file_name  text not null,
  primary key (salon_code, sort),
  unique (salon_code, file_name)
);

create table salon.lease_actions (
  n        integer primary key,
  sort     integer not null unique,
  action   text not null,
  location text not null,
  codes    json not null,
  why      text not null,
  owner    text not null,
  due      text not null,
  status   text not null
);

create table salon.billbacks (
  sort   integer primary key,
  code   text not null,
  store  text not null,
  what   text not null,
  low    numeric not null,
  high   numeric not null,
  who    text not null,
  status text not null,
  notes  text not null
);

-- Disagreements between sources. Both values are kept; nothing is resolved by the
-- database. Status changes will be an explicit, logged action once editing exists.
create table salon.discrepancies (
  id           text primary key,
  sort         integer not null unique,
  area         text not null,
  status       text not null check (status in ('pending', 'disputed', 'stale', 'unconfirmed')),
  title        text not null,
  original     text not null,
  newer        text not null,
  evidence     text not null,
  handling     text not null,
  confirm_with text not null
);

-- What each discrepancy concerns. Room, document and action links must point at a
-- real record (foreign keys); salons may be '*' for portfolio-wide items.
create table salon.discrepancy_links (
  discrepancy_id text not null references salon.discrepancies (id) on delete cascade,
  kind           text not null check (kind in ('documents', 'hvacTags', 'salons', 'actions', 'rooms', 'serials')),
  sort           integer not null,
  value          text,
  salon_code     text,
  room_id        text,
  file_name      text,
  action_n       integer references salon.lease_actions (n),
  primary key (discrepancy_id, kind, sort),
  foreign key (salon_code, room_id) references salon.rooms (salon_code, room_id),
  foreign key (salon_code, file_name) references salon.lease_documents (salon_code, file_name),
  check (
    case kind
      when 'rooms'     then salon_code is not null and room_id is not null
      when 'documents' then salon_code is not null and file_name is not null
      when 'actions'   then action_n is not null
      else value is not null
    end
  )
);

-- Deny by default: RLS on every table, read-only access for salon viewers, no
-- access at all for anonymous visitors, full access only for the service role.
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'salon' loop
    execute format('alter table salon.%I enable row level security', t);
    execute format('revoke all on salon.%I from public, anon, authenticated', t);
    execute format('grant select on salon.%I to authenticated', t);
    execute format('grant all on salon.%I to service_role', t);
    execute format(
      'create policy "salon viewers can read" on salon.%I for select to authenticated using ((select app.has_role(''salon_viewer'')))',
      t
    );
  end loop;
end
$$;

grant usage on all sequences in schema salon to service_role;
