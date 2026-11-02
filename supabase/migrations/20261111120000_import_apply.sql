-- Upload-to-rebuild (4b + 4c): review a new set of source data against what the Hub holds and apply it as ONE audited,
-- fully undoable batch. Forward-only; hub_admin only; nothing here truncates or reloads.
--
-- The candidate is a dataset in the shape Marissa's build produces (MODELS, SALONS, LEASES, ACTIONS, BILLBACKS,
-- LEASE_META). It is compared record by record, three ways:
--   base      = the record's source_snapshot (what the last import gave it)
--   current   = the record as it is in the Hub now (edits included)
--   candidate = the uploaded record
-- Per field: candidate = base -> nothing changed in the source, Hub edits stay; candidate != base and current = base ->
-- take the source; candidate = current -> already the same; otherwise a CONFLICT the reviewer decides.
-- Records only in the candidate are added, records only in the Hub that came from an import and were not edited are
-- removed, Hub-only (manual) records are never touched, and a record someone removed on purpose stays removed while the
-- source still says what it said. Salons, leases and models are never removed by an import.
--
-- salon_import_preview stores the candidate and shows the dry run; salon_import_apply recomputes everything, refuses a
-- review whose data changed in the meantime, re-checks every value with the edit rules, and writes the whole batch under
-- one batch id with audit kind 'import'; salon_undo_import puts every row back from the audit before-images.

-- 1. Tables and audit --------------------------------------------------------------------------------------------
alter table app.audit_log drop constraint audit_log_kind_check;
alter table app.audit_log add constraint audit_log_kind_check check (kind in ('edit', 'restore', 'revert', 'import'));

-- Stored findings get an id so their changes can be audited and undone like every other record.
alter table salon.data_gaps
  add column id uuid not null default gen_random_uuid(),
  add column version integer not null default 1,
  add column origin text not null default 'import' check (origin in ('import', 'manual')),
  add column source_snapshot jsonb,
  add column updated_by uuid,
  add column updated_at timestamptz;
create trigger stamp_snapshot before insert on salon.data_gaps for each row execute function salon.stamp_snapshot();
create trigger audit after insert or update or delete on salon.data_gaps for each row execute function salon.audit();

create table salon.import_reviews (
  id             uuid primary key default gen_random_uuid(),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  candidate      json not null,
  candidate_sha256 text not null,
  stamp          text not null,
  summary        jsonb not null,
  consumed_at    timestamptz
);
alter table salon.import_reviews enable row level security;
revoke all on salon.import_reviews from public, anon, authenticated;
grant all on salon.import_reviews to service_role;

create table salon.import_batches (
  id             uuid primary key,
  review_id      uuid references salon.import_reviews (id),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  note           text not null,
  candidate_sha256 text not null,
  summary        jsonb not null,
  undone_at      timestamptz,
  undone_by      uuid,
  undo_summary   jsonb
);
alter table salon.import_batches enable row level security;
revoke all on salon.import_batches from public, anon, authenticated;
grant select on salon.import_batches to authenticated;
grant all on salon.import_batches to service_role;
create policy "hub admins can read" on salon.import_batches for select to authenticated using ((select app.has_role('hub_admin')));

-- 2. A signed 'import' mark, and an audit trigger that trusts it ------------------------------------------------------
create function salon.mark_import(p_batch uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx text := txid_current()::text;
  sig text;
begin
  select encode(sha256(convert_to(s.secret || '|import|' || p_batch::text || '|' || tx, 'UTF8')), 'hex') into sig from app.audit_secret s;
  perform set_config('salon.change', jsonb_build_object('kind', 'import', 'batch', p_batch, 'tx', tx, 'sig', sig)::text, true);
end;
$$;
revoke all on function salon.mark_import(uuid) from public, anon, authenticated, service_role;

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
  batch uuid;
begin
  if system and coalesce(current_setting('salon.bulk_load', true), '') = 'on' then
    return null;
  end if;
  -- Trust the kind only if our own function signed it in this very transaction.
  if raw is not null then
    begin
      mark := raw::jsonb;
      if mark ->> 'kind' = 'import' then
        select encode(sha256(convert_to(s.secret || '|import|' || (mark ->> 'batch') || '|' || (mark ->> 'tx'), 'UTF8')), 'hex') into want from app.audit_secret s;
        if mark ->> 'sig' = want and mark ->> 'tx' = txid_current()::text then
          k := 'import';
          batch := (mark ->> 'batch')::uuid;
        end if;
      else
        select encode(sha256(convert_to(s.secret || '|' || (mark ->> 'kind') || '|' || coalesce(mark ->> 'ref', '') || '|' || (mark ->> 'tx'), 'UTF8')), 'hex')
          into want from app.audit_secret s;
        if mark ->> 'sig' = want and mark ->> 'tx' = txid_current()::text and mark ->> 'kind' in ('restore', 'revert') then
          k := mark ->> 'kind';
          ref := (mark ->> 'ref')::bigint;
        end if;
      end if;
    exception when others then
      k := 'edit';
      ref := null;
      batch := null;
    end;
  end if;
  insert into app.audit_log (user_id, table_name, row_id, action, before, after, batch_id, kind, restored_from)
  values ((select auth.uid()), tg_table_name,
          coalesce(keys ->> 'id', keys ->> 'code', keys ->> 'salon_code', keys ->> 'model_key', keys ->> 'key', keys ->> 'n'),
          lower(tg_op),
          -- a removed record keeps everything, its imported original included, so it can come back whole
          case when tg_op = 'DELETE' or k = 'import' then old_j else old_j - 'source_snapshot' end,
          case when k = 'import' then new_j else new_j - 'source_snapshot' end,
          coalesce(batch, case when system then nullif(current_setting('salon.batch_id', true), '')::uuid end),
          k, ref);
  return null;
end;
$$;
revoke all on function salon.audit() from public, anon, authenticated;

-- History labels an import by a person as an import.
create or replace function public.salon_history(p_table text, p_row_id text)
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
             'source', case when a.user_id is null or a.kind = 'import' then 'import' when a.kind = 'edit' then 'edit' else 'restore' end,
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

-- 3. What is compared -------------------------------------------------------------------------------------------------
-- In apply order. cols: the fields that come from the source (everything else, such as sort and version, is the Hub's).
-- obj: columns holding an object, compared and merged key by key. pk/sal/ver: how a record is identified.
create function salon._import_spec()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_array(
    jsonb_build_object('t', 'equipment_models', 'pk', 'model_key', 'sal', null, 'ver', true,
      'cols', array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lamp_note'], 'obj', array[]::text[],
      'copy', array['model_key']),
    jsonb_build_object('t', 'salons', 'pk', 'code', 'sal', 'code', 'ver', true,
      'cols', array['state', 'name', 'brand_code', 'phone', 'address', 'as_of', 'sqft', 'sheet', 'removed_note', 'tv', 'lease_min_tons'],
      'obj', array['tv', 'lease_min_tons'], 'copy', array['code', 'fix_counts', 'baseline_gaps']),
    jsonb_build_object('t', 'rooms', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['room_id', 'x', 'y', 'w', 'h', 'level', 'label', 'equip_present', 'inactive', 'stand_up', 'dims', 'map_label'],
      'obj', array[]::text[], 'copy', array['salon_code'], 'tol', array['x', 'y', 'w', 'h']),
    jsonb_build_object('t', 'room_equipment', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset'], 'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'hvac_units', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel', 'location_note', 'mfg', 'age', 'installed', 'retired', 'retired_date'],
      'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'removed_beds', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['rm', 'sn', 'note', 'level'], 'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'fixtures', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['fixture_key', 'what', 'x', 'y', 'inside'], 'obj', array[]::text[], 'copy', array['salon_code'], 'tol', array['x', 'y']),
    jsonb_build_object('t', 'doors', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['label', 'x', 'y', 'w', 'h'], 'obj', array[]::text[], 'copy', array['salon_code'], 'tol', array['x', 'y', 'w', 'h']),
    jsonb_build_object('t', 'legend_items', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['item'], 'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'data_gaps', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['item'], 'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'leases', 'pk', 'salon_code', 'sal', 'salon_code', 'ver', true,
      'cols', array['location', 'landlord', 'expires', 'options', 'notice_deadline', 'status', 'required_action', 'owner', 'center', 'landlord_full',
                    'hvac_lease', 'share', 'term_note', 'options_note', 'cam', 'directory', 'service', 'quick'],
      'obj', array['hvac_lease', 'cam', 'directory', 'service', 'quick'], 'copy', array['salon_code']),
    jsonb_build_object('t', 'lease_documents', 'pk', 'id', 'sal', 'salon_code', 'ver', true,
      'cols', array['file_name'], 'obj', array[]::text[], 'copy', array['salon_code']),
    jsonb_build_object('t', 'lease_actions', 'pk', 'id', 'sal', null, 'ver', true,
      'cols', array['action', 'location', 'codes', 'why', 'owner', 'due', 'status'], 'obj', array[]::text[], 'copy', array['n']),
    jsonb_build_object('t', 'billbacks', 'pk', 'id', 'sal', null, 'ver', true,
      'cols', array['code', 'store', 'what', 'low', 'high', 'who', 'status', 'notes'], 'obj', array[]::text[], 'copy', array[]::text[])
  );
$$;
revoke all on function salon._import_spec() from public, anon, authenticated;

-- A record's data with its object columns spread out one level ("cam.cap"), so Hub edits and source changes to
-- different keys of the same object never collide.
create function salon._import_flat(p_data jsonb, p_obj text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(f.k, f.v), '{}'::jsonb)
  from (
    select e.key as k, e.value as v from jsonb_each(coalesce(p_data, '{}'::jsonb)) e
    where not (e.key = any (p_obj) and jsonb_typeof(e.value) = 'object')
    union all
    select e.key || '.' || n.key, n.value
    from jsonb_each(coalesce(p_data, '{}'::jsonb)) e cross join lateral jsonb_each(e.value) n
    where e.key = any (p_obj) and jsonb_typeof(e.value) = 'object'
  ) f;
$$;
revoke all on function salon._import_flat(jsonb, text[]) from public, anon, authenticated;

-- The changed fields of one matched record: [{col, base, cur, cand, in_cand, st}] where st is take / same / conflict.
create function salon._import_cols(p_obj text[], p_tol text[], p_base jsonb, p_cur jsonb, p_cand jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with f as (
    select salon._import_flat(p_base, p_obj) as b, salon._import_flat(p_cur, p_obj) as c, salon._import_flat(p_cand, p_obj) as n
  ), ks as (
    select distinct k from f, lateral (select jsonb_object_keys(f.b) union select jsonb_object_keys(f.c) union select jsonb_object_keys(f.n)) x (k)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'col', ks.k, 'base', f.b -> ks.k, 'cur', f.c -> ks.k, 'cand', f.n -> ks.k, 'in_cand', f.n ? ks.k,
      'st', case
              when p_base is not null and coalesce(f.c -> ks.k, 'null'::jsonb) = coalesce(f.b -> ks.k, 'null'::jsonb) then 'take'
              when coalesce(f.c -> ks.k, 'null'::jsonb) = coalesce(f.n -> ks.k, 'null'::jsonb) then 'same'
              else 'conflict' end) order by ks.k), '[]'::jsonb)
  from ks, f
  where case when p_base is not null then coalesce(f.n -> ks.k, 'null'::jsonb) <> coalesce(f.b -> ks.k, 'null'::jsonb)
             else coalesce(f.n -> ks.k, 'null'::jsonb) <> coalesce(f.c -> ks.k, 'null'::jsonb) end
    -- map coordinates that differ by no more than 0.15 are the same (the sources and the published page differ by 0.1 here and there)
    and not (ks.k = any (p_tol)
             and jsonb_typeof(f.n -> ks.k) = 'number'
             and jsonb_typeof((case when p_base is not null then f.b else f.c end) -> ks.k) = 'number'
             and abs((f.n ->> ks.k)::numeric - ((case when p_base is not null then f.b else f.c end) ->> ks.k)::numeric) <= 0.15);
$$;
revoke all on function salon._import_cols(text[], text[], jsonb, jsonb, jsonb) from public, anon, authenticated;

-- A fingerprint of every record an import can change: if it differs, the review is stale.
create function salon._live_stamp()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  spec jsonb;
  q text := '';
begin
  for spec in select * from jsonb_array_elements(salon._import_spec()) loop
    q := q || case when q = '' then '' else ' union all ' end
         || format('select %L || '':'' || %s || '':'' || %s as x from salon.%I', spec ->> 't', (spec ->> 'pk') || '::text',
                   case when (spec ->> 'ver')::boolean then 'version::text' else '''0''' end, spec ->> 't');
  end loop;
  q := q || ' union all select ''lease_files:'' || id::text || '':'' || version::text from salon.lease_files';
  execute 'select md5(coalesce(string_agg(x, '','' order by x), '''')) from (' || q || ') s' into q;
  return q;
end;
$$;
revoke all on function salon._live_stamp() from public, anon, authenticated;

-- 4. The candidate, laid out like the live tables (temporary tables, gone at the end of the transaction) ---------------
create function salon._import_stage(p_candidate json)
returns void
language plpgsql
set search_path = ''
as $$
declare
  t text;
begin
  perform salon._check_dataset_keys(p_candidate);
  foreach t in array array['equipment_models', 'salons', 'rooms', 'room_equipment', 'hvac_units', 'removed_beds', 'fixtures', 'doors', 'legend_items',
                           'data_gaps', 'leases', 'lease_documents', 'lease_actions', 'billbacks'] loop
    execute format('drop table if exists pg_temp.st_%s', t);
    execute format('create temp table st_%1$s (like salon.%1$s including defaults) on commit drop', t);
  end loop;

  insert into pg_temp.st_equipment_models (model_key, sort, name, short, maker, level, time, total, lamps, lamp_note)
  select m.key, m.ord, m.value ->> 'name', m.value ->> 'short', m.value ->> 'maker', m.value ->> 'level',
         m.value ->> 'time', (m.value ->> 'total')::integer, m.value -> 'lamps', m.value ->> 'lampNote'
  from json_each(p_candidate -> 'MODELS') with ordinality as m (key, value, ord);

  insert into pg_temp.st_salons (code, sort, state, name, brand_code, phone, address, as_of, sqft, sheet, removed_note, tv, fix_counts, baseline_gaps, lease_min_tons)
  select s.key, s.ord, s.value ->> 'state', s.value ->> 'name', s.value ->> 'brandCode', s.value ->> 'phone',
         s.value ->> 'address', s.value ->> 'asOf', s.value ->> 'sqft', s.value ->> 'sheet', s.value ->> 'removedNote',
         s.value -> 'tv', s.value -> 'fixCounts', s.value -> 'baselineGaps', s.value -> 'leaseMinTons'
  from json_each(p_candidate -> 'SALONS') with ordinality as s (key, value, ord);

  insert into pg_temp.st_rooms (salon_code, sort, room_id, x, y, w, h, level, label, equip_present, inactive, stand_up, dims, map_label)
  select s.key, r.ord, r.value ->> 'id', (r.value ->> 'x')::numeric, (r.value ->> 'y')::numeric,
         (r.value ->> 'w')::numeric, (r.value ->> 'h')::numeric, r.value ->> 'level', r.value ->> 'label',
         r.value -> 'equip' is not null, (r.value ->> 'inactive')::boolean, (r.value ->> 'standUp')::boolean,
         r.value ->> 'dims', r.value ->> 'mapLabel'
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'rooms') with ordinality as r (value, ord);

  insert into pg_temp.st_room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, asset)
  select s.key, r.ord, e.ord, e.value ->> 'model', e.value ->> 'sn', e.value ->> 'time', e.value ->> 'variant',
         e.value -> 'notes', e.value ->> 'installed', e.value ->> 'mfg', e.value ->> 'article', e.value ->> 'asset'
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'rooms') with ordinality as r (value, ord)
  cross join lateral json_array_elements(coalesce(r.value -> 'equip', '[]'::json)) with ordinality as e (value, ord);

  insert into pg_temp.st_hvac_units (salon_code, sort, tag, pos, make, model, tons, style, sn, type, duct, fuel, location_note, mfg, age, installed, retired, retired_date)
  select s.key, u.ord, u.value ->> 'tag', u.value ->> 'pos', u.value ->> 'make', u.value ->> 'model', u.value -> 'tons',
         u.value ->> 'style', u.value ->> 'sn', u.value ->> 'type', u.value ->> 'duct', u.value ->> 'fuel',
         u.value ->> 'where', u.value ->> 'mfg', (u.value ->> 'age')::integer, u.value ->> 'installed',
         (u.value ->> 'retired')::boolean, u.value ->> 'retiredDate'
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'hvac') with ordinality as u (value, ord);

  insert into pg_temp.st_removed_beds (salon_code, sort, rm, sn, note, level)
  select s.key, x.ord, x.value ->> 'rm', x.value ->> 'sn', x.value ->> 'note', x.value ->> 'level'
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'removed') with ordinality as x (value, ord);

  insert into pg_temp.st_fixtures (salon_code, sort, fixture_key, what, x, y, inside)
  select s.key, f.ord, f.value ->> 'key', f.value ->> 'what', (f.value ->> 'x')::numeric, (f.value ->> 'y')::numeric, (f.value ->> 'inside')::boolean
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'fixtures') with ordinality as f (value, ord);

  insert into pg_temp.st_doors (salon_code, sort, label, x, y, w, h)
  select s.key, d.ord, d.value ->> 'label', (d.value ->> 'x')::numeric, (d.value ->> 'y')::numeric, (d.value ->> 'w')::numeric, (d.value ->> 'h')::numeric
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'doors') with ordinality as d (value, ord);

  insert into pg_temp.st_legend_items (salon_code, sort, item)
  select s.key, i.ord, i.value
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements_text(s.value -> 'legend') with ordinality as i (value, ord);

  insert into pg_temp.st_data_gaps (salon_code, sort, item)
  select s.key, i.ord, i.value
  from json_each(p_candidate -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements_text(s.value -> 'gaps') with ordinality as i (value, ord);

  insert into pg_temp.st_leases (salon_code, sort, location, landlord, expires, options, notice_deadline, status, required_action, owner, center,
                                 landlord_full, hvac_lease, share, term_note, options_note, cam, directory, service, quick)
  select l.key, l.ord, l.value ->> 'location', l.value ->> 'landlord', l.value ->> 'expires', l.value ->> 'options',
         l.value ->> 'noticeDeadline', l.value ->> 'status', l.value ->> 'requiredAction', l.value ->> 'owner',
         l.value ->> 'center', l.value ->> 'landlordFull', l.value -> 'hvacLease', l.value ->> 'share',
         l.value ->> 'termNote', l.value ->> 'optionsNote', l.value -> 'cam', l.value -> 'directory', l.value -> 'service', l.value -> 'quick'
  from json_each(p_candidate -> 'LEASES') with ordinality as l (key, value, ord);

  insert into pg_temp.st_lease_documents (salon_code, sort, file_name)
  select l.key, f.ord, f.value
  from json_each(p_candidate -> 'LEASES') as l (key, value)
  cross join lateral json_array_elements_text(l.value -> 'documents') with ordinality as f (value, ord);

  insert into pg_temp.st_lease_actions (n, sort, action, location, codes, why, owner, due, status)
  select (a.value ->> 'n')::integer, a.ord, a.value ->> 'action', a.value ->> 'location', a.value -> 'codes',
         a.value ->> 'why', a.value ->> 'owner', a.value ->> 'due', a.value ->> 'status'
  from json_array_elements(p_candidate -> 'ACTIONS') with ordinality as a (value, ord);

  insert into pg_temp.st_billbacks (sort, code, store, what, low, high, who, status, notes)
  select b.ord, b.value ->> 'code', b.value ->> 'store', b.value ->> 'what', (b.value ->> 'low')::numeric,
         (b.value ->> 'high')::numeric, b.value ->> 'who', b.value ->> 'status', b.value ->> 'notes'
  from json_array_elements(p_candidate -> 'BILLBACKS') with ordinality as b (value, ord);
end;
$$;
revoke all on function salon._import_stage(json) from public, anon, authenticated;

-- How a record is recognised across the Hub and the candidate. The key is worked out from the record as it was when
-- it was imported (its source_snapshot), so a Hub edit of a serial, tag or number never turns the record into a
-- "removed + added" pair. A bed is its place in its room and a fixture its type (nth of that type), so a corrected
-- serial or a moved fixture is one change, not a removal and an addition. k is that record; for beds p_rooms yields the key of the room they sit in (same rule).
create function salon._import_keyexpr(p_table text, p_rooms text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table
    when 'equipment_models' then 'k.model_key'
    when 'salons' then 'k.code'
    when 'rooms' then 'k.salon_code || ''/'' || coalesce(nullif(k.room_id, ''''), ''~'' || coalesce(k.label, ''''))'
    when 'room_equipment' then
      '(' || p_rooms || ') || ''#'' || k.sort::text'
    when 'hvac_units' then 'k.salon_code || ''/'' || k.tag'
    when 'removed_beds' then 'k.salon_code || ''/'' || k.rm || ''/'' || k.sn'
    when 'fixtures' then 'k.salon_code || ''/'' || k.fixture_key'
    when 'doors' then 'k.salon_code || ''/'' || k.label'
    when 'legend_items' then 'k.salon_code || ''/'' || k.item'
    when 'data_gaps' then 'k.salon_code || ''/'' || k.item'
    when 'leases' then 'k.salon_code'
    when 'lease_documents' then 'k.salon_code || ''/'' || k.file_name'
    when 'lease_actions' then 'k.n::text'
    when 'billbacks' then 'k.code || ''/'' || k.store || ''/'' || k.what'
  end;
$$;
revoke all on function salon._import_keyexpr(text, text) from public, anon, authenticated;

-- (Findings an import adds to a salon's stored gaps go after the existing ones; their order within the upload is kept.)
-- Fills imp_rows with one side: 'live' (the Hub) or 'cand' (the staged candidate).
create function salon._import_collect(p_side text, p_only text default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  spec jsonb;
  t text;
  rel text;
  snapx text;
  room_key text;
  parent text;
  salx text;
begin
  for spec in select * from jsonb_array_elements(salon._import_spec()) loop
    t := spec ->> 't';
    if p_only is not null and t <> p_only then
      continue;
    end if;
    rel := case when p_side like 'live%' then 'salon.' || t else 'pg_temp.st_' || t end;
    snapx := case when p_side like 'live%' then 'coalesce(t.source_snapshot, to_jsonb(t) - ''source_snapshot'')' else 'to_jsonb(t)' end;
    -- the key of the room a bed sits in (same rule, same side)
    room_key := format('select kr.salon_code || ''/'' || coalesce(nullif(kr.room_id, ''''), ''~'' || coalesce(kr.label, '''')) from %s r cross join lateral jsonb_populate_record(null::salon.rooms, %s) kr where r.salon_code = k.salon_code and r.sort = k.room_sort limit 1',
                       case when p_side like 'live%' then 'salon.rooms' else 'pg_temp.st_rooms' end,
                       case when p_side like 'live%' then 'coalesce(r.source_snapshot, to_jsonb(r) - ''source_snapshot'')' else 'to_jsonb(r)' end);
    parent := case when t = 'room_equipment' then '(' || room_key || ')' else 'null::text' end;
    salx := case when spec ->> 'sal' is null then 'null::text' else 't.' || (spec ->> 'sal') end;
    execute format($q$
      insert into imp_rows (side, tbl, key, parent, salon_code, sort, id, version, origin, tid, data, snap)
      select %1$L, %2$L,
             b.key || case when row_number() over (partition by b.key order by b.ksort, b.sort) > 1 then '~' || row_number() over (partition by b.key order by b.ksort, b.sort) else '' end,
             b.parent, b.sal, b.sort, b.id, b.version, b.origin, b.tid, b.data, b.snap
      from (
        select %3$s as key, %4$s as parent, %5$s as sal, t.sort as sort, k.sort as ksort, t.%6$I::text as id,
               %7$s as version, %8$s as origin, t.ctid as tid,
               (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(t)) e where e.key = any (%9$L::text[])) as data,
               (select jsonb_object_agg(e.key, e.value) from jsonb_each(t.source_snapshot) e where e.key = any (%9$L::text[])) as snap
        from %10$s t cross join lateral jsonb_populate_record(null::salon.%11$I, %12$s) k
      ) b
    $q$, p_side, t, salon._import_keyexpr(t, room_key), parent, salx, spec ->> 'pk',
         case when (spec ->> 'ver')::boolean then 't.version' else 'null::integer' end,
         case when (spec ->> 'ver')::boolean then 't.origin' else '''import''::text' end,
         (select array_agg(c) from jsonb_array_elements_text(spec -> 'cols') c), rel, t, snapx);
  end loop;
end;
$$;
revoke all on function salon._import_collect(text, text) from public, anon, authenticated;

-- 5. The edit rules, applied to a value that is about to be written -----------------------------------------------------
create function salon._import_check(p_table text, p_col text, p_value jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return;
  end if;
  if p_table = 'rooms' and p_col <> 'equip_present' then
    perform salon._check_room_value(p_col, p_value);
  elsif p_table = 'room_equipment' and p_col <> 'model' then
    perform salon._check_bed_value(p_col, p_value);
  elsif p_table = 'hvac_units' and p_col <> 'age' then
    perform salon._check_hvac_value(p_col, p_value);
  elsif p_table = 'fixtures' then
    perform salon._check_fixture_value(p_col, p_value);
  elsif p_table = 'doors' then
    perform salon._check_door_value(p_col, p_value);
  elsif p_table = 'lease_actions' then
    perform salon._check_action_value(p_col, p_value);
  elsif p_table = 'billbacks' then
    perform salon._check_billback_value(p_col, p_value);
  end if;
end;
$$;
revoke all on function salon._import_check(text, text, jsonb) from public, anon, authenticated;

-- 6. The comparison -----------------------------------------------------------------------------------------------------
-- Leaves imp_items: one row per record that differs, with its fields, in a temporary table for the caller to read.
create function salon._import_diff()
returns void
language plpgsql
set search_path = ''
as $$
declare
  spec jsonb;
  t text;
  obj text[];
  r record;
  cols jsonb;
  op text;
  probs jsonb;
  c jsonb;
  cand_salons text[];
  cand_leases text[];
  has_docs boolean;
  tomb boolean;
begin
  drop table if exists imp_items;
  create temp table imp_items (
    item text primary key, tbl text not null, key text not null, op text not null, salon_code text, live_id text, live_version integer, cand_tid tid,
    parent text, sort integer, cols jsonb not null default '[]', problems jsonb not null default '[]'
  ) on commit drop;

  select array_agg(code) into cand_salons from pg_temp.st_salons;
  select array_agg(salon_code) into cand_leases from pg_temp.st_leases;
  has_docs := exists (select 1 from pg_temp.st_lease_documents);

  for spec in select * from jsonb_array_elements(salon._import_spec()) loop
    t := spec ->> 't';
    obj := array(select jsonb_array_elements_text(spec -> 'obj'));
    if t = 'lease_documents' and not has_docs then
      continue;
    end if;
    for r in
      select coalesce(l.key, c2.key) as key, l.id as live_id, l.version as live_version, l.origin as live_origin, l.data as cur, l.snap as snap,
             l.salon_code as live_sal, l.sort as live_sort,
             c2.data as cand, c2.tid as cand_tid, c2.parent as cand_parent, c2.salon_code as cand_sal, c2.sort as cand_sort,
             (l.key is not null) as in_live, (c2.key is not null) as in_cand
      from (select * from imp_rows where side = 'live' and tbl = t) l
      full join (select * from imp_rows where side = 'cand' and tbl = t) c2 on c2.key = l.key
      order by coalesce(l.sort, c2.sort), coalesce(l.key, c2.key)
    loop
      cols := '[]'::jsonb;
      probs := '[]'::jsonb;
      if r.in_live and r.in_cand then
        cols := salon._import_cols(obj, array(select jsonb_array_elements_text(coalesce(spec -> 'tol', '[]'::jsonb))), r.snap, r.cur, r.cand);
        if jsonb_array_length(cols) = 0 then
          continue;
        end if;
        op := case when exists (select 1 from jsonb_array_elements(cols) x where x ->> 'st' = 'conflict') then 'conflict'
                   when exists (select 1 from jsonb_array_elements(cols) x where x ->> 'st' = 'take') then 'update'
                   else 'snapshot' end;
        -- the values about to be written must pass the edit rules
        if op <> 'snapshot' then
          for c in select x from jsonb_array_elements(cols) x where x ->> 'st' <> 'same' loop
            begin
              perform salon._import_check(t, split_part(c ->> 'col', '.', 1), c -> 'cand');
            exception when others then
              probs := probs || jsonb_build_array(jsonb_build_object('col', c ->> 'col', 'message', sqlerrm));
            end;
          end loop;
        end if;
        insert into imp_items (item, tbl, key, op, salon_code, live_id, live_version, cand_tid, sort, cols, problems)
        values (t || '|' || r.key, t, r.key, op, coalesce(r.live_sal, r.cand_sal), r.live_id, r.live_version, r.cand_tid, r.live_sort, cols, probs);
      elsif r.in_cand then
        -- Only in the upload. A salon or lease the Hub does not have yet is added whole; a record someone removed on purpose stays removed.
        tomb := exists (
          select 1 from app.audit_log a
          where a.table_name = t and a.action = 'delete' and a.kind = 'edit'
            and (r.cand_sal is null or a.before ->> 'salon_code' = r.cand_sal)
            and case when jsonb_typeof(a.before -> 'source_snapshot') = 'object'
                     then (select jsonb_object_agg(e.key, e.value) from jsonb_each(a.before -> 'source_snapshot') e where e.key = any (array(select jsonb_array_elements_text(spec -> 'cols'))))
                end = r.cand
            and not exists (select 1 from imp_rows lv where lv.side = 'live' and lv.tbl = t and lv.id = a.row_id));
        probs := '[]'::jsonb;
        for c in select jsonb_build_object('col', e.key, 'val', e.value) from jsonb_each(r.cand) e loop
          begin
            perform salon._import_check(t, c ->> 'col', c -> 'val');
          exception when others then
            probs := probs || jsonb_build_array(jsonb_build_object('col', c ->> 'col', 'message', sqlerrm));
          end;
        end loop;
        insert into imp_items (item, tbl, key, op, salon_code, cand_tid, parent, sort, cols, problems)
        values (t || '|' || r.key, t, r.key, case when tomb then 'kept_removed' else 'add' end, r.cand_sal, r.cand_tid, r.cand_parent, r.cand_sort,
                jsonb_build_array(jsonb_build_object('col', '*', 'cand', r.cand)), case when tomb then '[]'::jsonb else probs end);
      else
        -- Only in the Hub: Hub-only records, salons the upload does not mention, and models, salons and leases are left alone.
        if (r.live_origin = 'manual' and r.snap is null) or t in ('salons', 'leases', 'equipment_models') then
          continue;
        end if;
        if t = 'lease_documents' then
          if not (r.live_sal = any (coalesce(cand_leases, array[]::text[]))) then
            continue;
          end if;
        elsif r.live_sal is not null and not (r.live_sal = any (coalesce(cand_salons, array[]::text[]))) then
          continue;
        end if;
        insert into imp_items (item, tbl, key, op, salon_code, live_id, live_version, sort, cols)
        values (t || '|' || r.key, t, r.key, case when r.snap is not null and r.snap = r.cur then 'remove' else 'conflict_remove' end, r.live_sal, r.live_id, r.live_version, r.live_sort,
                jsonb_build_array(jsonb_build_object('col', '*', 'cur', r.cur, 'base', r.snap)));
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function salon._import_diff() from public, anon, authenticated;

-- imp_rows is created by the callers
create function salon._import_prepare(p_candidate json)
returns void
language plpgsql
set search_path = ''
as $$
begin
  drop table if exists imp_rows;
  create temp table imp_rows (side text, tbl text, key text, parent text, salon_code text, sort integer, id text, version integer, origin text, tid tid, data jsonb, snap jsonb) on commit drop;
  perform salon._import_stage(p_candidate);
  perform salon._import_collect('live');
  perform salon._import_collect('cand');
  perform salon._import_diff();
end;
$$;
revoke all on function salon._import_prepare(json) from public, anon, authenticated;

create function salon._import_order()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_agg(s ->> 't') from jsonb_array_elements(salon._import_spec()) s;
$$;
revoke all on function salon._import_order() from public, anon, authenticated;

create function salon._import_summary()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  return jsonb_build_object(
    'byTable', coalesce((select jsonb_object_agg(x.tbl, x.ops) from (
                 select tbl, jsonb_object_agg(op, n) as ops from (select tbl, op, count(*) as n from imp_items group by 1, 2) q group by tbl) x), '{}'::jsonb),
    'bySalon', coalesce((select jsonb_object_agg(coalesce(x.salon_code, '(portfolio)'), x.n) from (
                 select salon_code, count(*) as n from imp_items where op <> 'snapshot' and op <> 'kept_removed' group by 1) x), '{}'::jsonb),
    'ops', coalesce((select jsonb_object_agg(op, n) from (select op, count(*) as n from imp_items group by 1) q), '{}'::jsonb),
    'conflicts', (select count(*) from imp_items where op in ('conflict', 'conflict_remove')),
    'blocked', (select count(*) from imp_items where jsonb_array_length(problems) > 0 and op in ('add', 'update', 'conflict')),
    'missingSalons', coalesce((select jsonb_agg(code order by code) from salon.salons where code not in (select code from pg_temp.st_salons)), '[]'::jsonb),
    'documentsCompared', exists (select 1 from pg_temp.st_lease_documents)
  );
end;
$$;
revoke all on function salon._import_summary() from public, anon, authenticated;

-- The records of the dry run, for the review screen.
create function salon._import_items()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  return coalesce((select jsonb_agg(jsonb_build_object('item', i.item, 'table', i.tbl, 'key', i.key, 'op', i.op, 'salon', i.salon_code, 'cols', i.cols, 'problems', i.problems)
                           order by (select o.ord from jsonb_array_elements_text(salon._import_order()) with ordinality o (v, ord) where o.v = i.tbl), i.sort nulls last, i.key)
                   from imp_items i), '[]'::jsonb);
end;
$$;
revoke all on function salon._import_items() from public, anon, authenticated;

-- 7. Review ---------------------------------------------------------------------------------------------------------------
create function public.salon_import_preview(p_candidate json)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
  sha text;
  summary jsonb;
  stamp text;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only a Leadership Hub administrator can import source data' using errcode = '42501';
  end if;
  if p_candidate is null or json_typeof(p_candidate) <> 'object' or p_candidate -> 'SALONS' is null or json_typeof(p_candidate -> 'SALONS') <> 'object' then
    raise exception 'That file is not a Salon Details dataset (it needs SALONS)' using errcode = '22023';
  end if;
  if length(p_candidate::text) > 20000000 then
    raise exception 'That file is too large (at most 20 MB)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_import'));
  perform salon._import_prepare(p_candidate);
  stamp := salon._live_stamp();
  summary := salon._import_summary();
  sha := encode(sha256(convert_to(p_candidate::text, 'UTF8')), 'hex');
  insert into salon.import_reviews (created_by, candidate, candidate_sha256, stamp, summary)
  values ((select auth.uid()), p_candidate, sha, stamp, summary)
  returning id into rid;
  return jsonb_build_object('review', rid, 'sha256', sha, 'summary', summary, 'items', salon._import_items());
end;
$$;
revoke all on function public.salon_import_preview(json) from public, anon;
grant execute on function public.salon_import_preview(json) to authenticated;

-- 8. Apply ------------------------------------------------------------------------------------------------------------------
-- The next free position at a salon / overall; positions are never reused.
create function salon._import_next_sort(p_table text, p_salon text, p_room_sort integer default null)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  n integer;
begin
  if p_table = 'room_equipment' then
    select greatest(
             coalesce((select max(e.sort) from salon.room_equipment e where e.salon_code = p_salon and e.room_sort = p_room_sort), 0),
             coalesce((select max((a.before ->> 'sort')::integer) from app.audit_log a
                        where a.table_name = 'room_equipment' and a.action = 'delete' and a.before ->> 'salon_code' = p_salon
                          and (a.before ->> 'room_sort')::integer = p_room_sort), 0)) + 1 into n;
    return n;
  elsif p_table in ('salons', 'equipment_models', 'leases') then
    execute format('select coalesce(max(sort), 0) + 1 from salon.%I', p_table) into n;
    return n;
  elsif p_salon is null then
    return salon._next_sort_global(p_table);
  end if;
  return salon._next_sort(p_table, p_salon);
end;
$$;
revoke all on function salon._import_next_sort(text, text, integer) from public, anon, authenticated;

create function salon._json_drop(p_obj json, p_keys text[])
returns json
language sql
immutable
set search_path = ''
as $$
  select coalesce(json_object_agg(c.key, c.value order by c.ord), '{}'::json)
  from json_each(p_obj) with ordinality as c (key, value, ord)
  where c.key <> all (p_keys);
$$;
revoke all on function salon._json_drop(json, text[]) from public, anon, authenticated;

-- fix_counts follow the fixtures (key -> count, in order of first appearance).
create function salon._import_recount(p_code text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  counts json;
begin
  select coalesce(json_object_agg(f.fixture_key, f.n order by f.first_sort), '{}'::json) into counts
  from (select fixture_key, count(*) as n, min(sort) as first_sort from salon.fixtures where salon_code = p_code group by fixture_key) f;
  update salon.salons s set fix_counts = counts, version = s.version + 1, updated_by = (select auth.uid()), updated_at = now()
  where s.code = p_code and s.fix_counts::jsonb is distinct from counts::jsonb;
end;
$$;
revoke all on function salon._import_recount(text) from public, anon, authenticated;

-- The reviewer's decision for one field of one record: 'source', 'hub' or 'skip' (null = not decided).
create function salon._import_pick(p_choices jsonb, p_item text, p_col text, p_st text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  c jsonb := p_choices -> p_item;
  d text;
begin
  if c is not null and jsonb_typeof(c) = 'string' then
    d := c #>> '{}';
    if d = 'skip' then
      return 'skip';
    end if;
    if p_st = 'conflict' then
      return d;
    end if;
    return case when d = 'hub' then 'hub' else 'source' end;
  elsif c is not null and jsonb_typeof(c) = 'object' then
    d := c ->> p_col;
    if d is not null then
      return d;
    end if;
  end if;
  return case when p_st = 'conflict' then null else 'source' end;
end;
$$;
revoke all on function salon._import_pick(jsonb, text, text, text) from public, anon, authenticated;

create function salon._import_bump(p_done jsonb, p_table text, p_op text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_done || jsonb_build_object(p_table, coalesce(p_done -> p_table, '{}'::jsonb) || jsonb_build_object(p_op, coalesce((p_done -> p_table ->> p_op)::integer, 0) + 1));
$$;
revoke all on function salon._import_bump(jsonb, text, text) from public, anon, authenticated;

create function public.salon_import_apply(p_review uuid, p_choices jsonb, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rev record;
  batch uuid := gen_random_uuid();
  spec jsonb;
  t text;
  it record;
  c jsonb;
  d text;
  obj text[];
  undecided integer := 0;
  blocked integer := 0;
  done jsonb := '{}'::jsonb;
  n_total integer := 0;
  touched text[] := array[]::text[];
  nm text := btrim(coalesce(p_note, ''));
  -- one record
  live_row jsonb;
  snap jsonb;
  taken jsonb;
  sets text[];
  after_flat jsonb;
  cand_flat jsonb;
  cand_data jsonb;
  cur_data jsonb;
  new_snap jsonb;
  o text;
  k text;
  objval json;
  keys_set jsonb;
  keys_drop text[];
  pk text;
  sorting integer;
  room_sort integer;
  colnames text;
  rows_hit integer;
  copycols text;
  allcols text;
  extra_vals text;
  extra_cols text;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only a Leadership Hub administrator can import source data' using errcode = '42501';
  end if;
  if nm = '' then
    raise exception 'note cannot be blank' using errcode = '22023';
  end if;
  if length(nm) > 500 then
    raise exception 'note is too long (at most 500 characters)' using errcode = '22023';
  end if;
  if p_choices is null or jsonb_typeof(p_choices) <> 'object' then
    p_choices := '{}'::jsonb;
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_import'));
  select * into rev from salon.import_reviews where id = p_review for update;
  if not found then
    raise exception 'That review no longer exists. Run the review again.' using errcode = 'SL404';
  end if;
  if rev.consumed_at is not null then
    raise exception 'That review was already applied' using errcode = '22023';
  end if;
  if rev.stamp is distinct from salon._live_stamp() then
    raise exception 'The data changed since this review. Run the review again.' using errcode = 'SL409';
  end if;

  perform salon._import_prepare(rev.candidate::json);

  -- every conflict decided; nothing that fails the edit rules goes in unless it is skipped
  for it in select * from imp_items where op in ('conflict', 'conflict_remove', 'add', 'update') loop
    if p_choices ->> it.item = 'skip' then
      continue;
    end if;
    if it.op = 'conflict_remove' then
      if coalesce(salon._import_pick(p_choices, it.item, '*', 'conflict'), '') not in ('source', 'hub') then
        undecided := undecided + 1;
      end if;
      continue;
    end if;
    for c in select x from jsonb_array_elements(it.cols) x where x ->> 'st' = 'conflict' loop
      if coalesce(salon._import_pick(p_choices, it.item, c ->> 'col', 'conflict'), '') not in ('source', 'hub') then
        undecided := undecided + 1;
      end if;
    end loop;
    if jsonb_array_length(it.problems) > 0 then
      blocked := blocked + 1;
    end if;
  end loop;
  if undecided > 0 then
    raise exception 'Decide every conflict first (% left)', undecided using errcode = '22023';
  end if;
  if blocked > 0 then
    raise exception '% records do not pass the edit rules. Skip them or fix the source.', blocked using errcode = '22023';
  end if;

  perform salon.mark_import(batch);

  for spec in select * from jsonb_array_elements(salon._import_spec()) loop
    t := spec ->> 't';
    pk := spec ->> 'pk';
    obj := array(select jsonb_array_elements_text(spec -> 'obj'));
    colnames := (select string_agg(quote_ident(x), ', ') from jsonb_array_elements_text(spec -> 'cols') x);
    copycols := (select string_agg(quote_ident(x), ', ') from jsonb_array_elements_text(spec -> 'copy') x);

    if t = 'room_equipment' then
      perform salon._import_collect('live2', 'rooms');
    end if;
    -- additions and updates, in table order
    for it in select * from imp_items where tbl = t and op in ('add', 'update', 'conflict', 'snapshot') order by sort nulls last, key loop
      if p_choices ->> it.item = 'skip' then
        continue;
      end if;
      if it.op = 'add' then
        sorting := null;
        room_sort := null;
        if t = 'room_equipment' then
          select lr.sort into room_sort from imp_rows lr where lr.side = 'live2' and lr.tbl = 'rooms' and lr.key = it.parent limit 1;
          if room_sort is null then
            raise exception 'The room % for a bed does not exist (skip the bed or the room change)', it.parent using errcode = '22023';
          end if;
          sorting := salon._import_next_sort(t, it.salon_code, room_sort);
        else
          sorting := salon._import_next_sort(t, it.salon_code);
        end if;
        extra_cols := case when t = 'room_equipment' then ', room_sort, sort' else ', sort' end;
        extra_vals := case when t = 'room_equipment' then format(', %s, %s', room_sort, sorting) else format(', %s', sorting) end;
        execute format('insert into salon.%1$I (%2$s%3$s%4$s, version, updated_by, updated_at) select %5$s%6$s%7$s, 1, $1, now() from pg_temp.st_%1$s s where s.ctid = $2',
                       t, colnames, case when copycols is null then '' else ', ' || copycols end, extra_cols,
                       (select string_agg('s.' || quote_ident(x), ', ') from jsonb_array_elements_text(spec -> 'cols') x),
                       case when copycols is null then '' else ', ' || (select string_agg('s.' || quote_ident(x), ', ') from jsonb_array_elements_text(spec -> 'copy') x) end,
                       extra_vals)
          using (select auth.uid()), it.cand_tid;
        done := salon._import_bump(done, t, 'add');
        touched := touched || coalesce(it.salon_code, '');
        continue;
      end if;

      -- update or snapshot: work out the new values field by field
      execute format('select to_jsonb(t), t.source_snapshot from salon.%I t where t.%I::text = $1', t, pk) into live_row, snap using it.live_id;
      if live_row is null then
        raise exception 'A record changed while applying (%)', it.item using errcode = 'SL409';
      end if;
      cand_data := (select jsonb_object_agg(e.key, e.value) from jsonb_each(
                      (select data from imp_rows where side = 'cand' and tbl = t and key = it.key)) e);
      cur_data := (select jsonb_object_agg(e.key, e.value) from jsonb_each(live_row) e where e.key = any (array(select jsonb_array_elements_text(spec -> 'cols'))));
      after_flat := salon._import_flat(cur_data, obj);
      cand_flat := salon._import_flat(cand_data, obj);
      sets := array[]::text[];
      keys_set := '{}'::jsonb;
      keys_drop := array[]::text[];
      for c in select x from jsonb_array_elements(it.cols) x where x ->> 'st' <> 'same' loop
        d := salon._import_pick(p_choices, it.item, c ->> 'col', c ->> 'st');
        if d = 'source' then
          if position('.' in c ->> 'col') > 0 then
            o := split_part(c ->> 'col', '.', 1);
            k := substr(c ->> 'col', length(o) + 2);
            if (c ->> 'in_cand')::boolean then
              keys_set := jsonb_set(keys_set, array[o], coalesce(keys_set -> o, '{}'::jsonb) || jsonb_build_object(k, c -> 'cand'));
              after_flat := after_flat || jsonb_build_object(c ->> 'col', c -> 'cand');
            else
              keys_drop := keys_drop || (o || '.' || k);
              after_flat := after_flat - (c ->> 'col');
            end if;
          else
            sets := sets || format('%I = (jsonb_populate_record(null::salon.%I, %L::jsonb)).%I', c ->> 'col', t, jsonb_build_object(c ->> 'col', c -> 'cand'), c ->> 'col');
            after_flat := after_flat || jsonb_build_object(c ->> 'col', c -> 'cand');
          end if;
        end if;
      end loop;
      -- object columns: merge key by key, keeping the stored order
      for o in select jsonb_object_keys(keys_set) loop
        execute format('select t.%I from salon.%I t where t.%I::text = $1', o, t, pk) into objval using it.live_id;
        objval := salon._json_merge(coalesce(objval, '{}'::json), keys_set -> o);
        sets := sets || format('%I = %L::json', o, objval::text);
      end loop;
      foreach k in array keys_drop loop
        o := split_part(k, '.', 1);
        execute format('select t.%I from salon.%I t where t.%I::text = $1', o, t, pk) into objval using it.live_id;
        objval := salon._json_drop(coalesce(objval, '{}'::json), array[substr(k, length(o) + 2)]);
        sets := array_append(array(select s2 from unnest(sets) s2 where s2 not like quote_ident(o) || ' = %'), format('%I = %L::json', o, objval::text));
      end loop;
      new_snap := coalesce(snap, live_row - array['version', 'origin', 'source_snapshot', 'updated_by', 'updated_at']) || cand_data;
      execute format('update salon.%1$I t set %2$ssource_snapshot = $2, origin = $3, version = t.version + 1, updated_by = $4, updated_at = now() where t.%3$I::text = $1 and t.version = $5',
                     t, case when cardinality(sets) = 0 then '' else array_to_string(sets, ', ') || ', ' end, pk)
        using it.live_id, new_snap, case when jsonb_strip_nulls(after_flat) = jsonb_strip_nulls(cand_flat) then 'import' else 'manual' end, (select auth.uid()), it.live_version;
      get diagnostics rows_hit = row_count;
      if rows_hit <> 1 then
        raise exception 'A record changed while applying (%)', it.item using errcode = 'SL409';
      end if;
      done := salon._import_bump(done, t, it.op);
      touched := touched || coalesce(it.salon_code, '');
    end loop;
  end loop;

  -- removals, last, in reverse table order (beds before their rooms)
  for t in select s ->> 't' from jsonb_array_elements(salon._import_spec()) with ordinality as x (s, ord) order by ord desc loop
    pk := (select s ->> 'pk' from jsonb_array_elements(salon._import_spec()) s where s ->> 't' = t);
    for it in select * from imp_items where tbl = t and op in ('remove', 'conflict_remove') order by sort desc nulls last loop
      if p_choices ->> it.item = 'skip' then
        continue;
      end if;
      if it.op = 'conflict_remove' and salon._import_pick(p_choices, it.item, '*', 'conflict') <> 'source' then
        continue;
      end if;
      if (select (s ->> 'ver')::boolean from jsonb_array_elements(salon._import_spec()) s where s ->> 't' = t) then
        execute format('delete from salon.%I where %I::text = $1 and version = $2', t, pk) using it.live_id, it.live_version;
      else
        execute format('delete from salon.%I where %I::text = $1', t, pk) using it.live_id;
      end if;
      get diagnostics rows_hit = row_count;
      if rows_hit <> 1 then
        raise exception 'A record changed while applying (%)', it.item using errcode = 'SL409';
      end if;
      done := salon._import_bump(done, t, 'remove');
      touched := touched || coalesce(it.salon_code, '');
    end loop;
  end loop;

  -- fix_counts follow the fixtures of every salon whose fixtures changed
  for k in select distinct i.salon_code from imp_items i where i.tbl = 'fixtures' and i.salon_code is not null and i.op in ('add', 'update', 'remove', 'conflict', 'conflict_remove') loop
    perform salon._import_recount(k);
  end loop;

  perform set_config('salon.change', '', true);
  insert into salon.import_batches (id, review_id, created_by, note, candidate_sha256, summary)
  values (batch, rev.id, (select auth.uid()), nm, rev.candidate_sha256, jsonb_build_object('changes', done));
  update salon.import_reviews set consumed_at = now() where id = rev.id;
  return jsonb_build_object('batch', batch, 'changes', done);
end;
$$;
revoke all on function public.salon_import_apply(uuid, jsonb, text) from public, anon;
grant execute on function public.salon_import_apply(uuid, jsonb, text) to authenticated;

-- 9. Undo ---------------------------------------------------------------------------------------------------------------------
create function public.salon_undo_import(p_batch uuid, p_only_untouched boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b record;
  a record;
  spec jsonb;
  t text;
  pk text;
  has_ver boolean;
  firsts jsonb := '{}'::jsonb;
  cur jsonb;
  expect_gone boolean;
  stale text[] := array[]::text[];
  skip_rows jsonb := '[]'::jsonb;
  undone integer := 0;
  skipped integer := 0;
  min_id bigint;
  target jsonb;
  cols text[];
  sets text;
  rowkey text;
  ccol record;
  objval json;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only a Leadership Hub administrator can undo an import' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_import'));
  select * into b from salon.import_batches where id = p_batch for update;
  if not found then
    raise exception 'That import no longer exists' using errcode = 'SL404';
  end if;
  if b.undone_at is not null then
    raise exception 'That import was already undone' using errcode = '22023';
  end if;

  -- per record: the first change in the batch (its before-image is the state to go back to) and the last one (what the
  -- record must still look like for the undo to be safe)
  create temp table undo_rows on commit drop as
  select x.table_name, x.row_id,
         (array_agg(x.id order by x.id))[1] as first_id, (array_agg(x.id order by x.id desc))[1] as last_id
  from app.audit_log x where x.batch_id = p_batch and x.kind = 'import' group by x.table_name, x.row_id;
  if not exists (select 1 from undo_rows) then
    raise exception 'That import changed nothing to undo' using errcode = '22023';
  end if;

  for a in select u.*, f.action as first_action, f.before as first_before, l.action as last_action, l.after as last_after
           from undo_rows u join app.audit_log f on f.id = u.first_id join app.audit_log l on l.id = u.last_id loop
    select s into spec from jsonb_array_elements(salon._import_spec()) s where s ->> 't' = a.table_name;
    pk := spec ->> 'pk';
    has_ver := (spec ->> 'ver')::boolean;
    execute format('select to_jsonb(t) from salon.%I t where t.%I::text = $1', a.table_name, pk) into cur using a.row_id;
    if a.last_action = 'delete' then
      expect_gone := true;
      if cur is not null then
        stale := stale || (a.table_name || ' ' || a.row_id);
      end if;
    elsif cur is null or (has_ver and (cur ->> 'version')::integer is distinct from (a.last_after ->> 'version')::integer) then
      stale := stale || (a.table_name || ' ' || a.row_id);
    end if;
  end loop;
  if cardinality(stale) > 0 and not p_only_untouched then
    raise exception '% records changed after this import (for example %). Undo only the untouched ones, or change them back first.', cardinality(stale), stale[1] using errcode = 'SL409';
  end if;

  select min(first_id) into min_id from undo_rows;
  perform salon.mark_change('revert', min_id);

  for a in select u.*, f.action as first_action, f.before as first_before, l.after as last_after
           from undo_rows u join app.audit_log f on f.id = u.first_id join app.audit_log l on l.id = u.last_id order by u.last_id desc loop
    if (a.table_name || ' ' || a.row_id) = any (stale) then
      skipped := skipped + 1;
      continue;
    end if;
    select s into spec from jsonb_array_elements(salon._import_spec()) s where s ->> 't' = a.table_name;
    t := a.table_name;
    pk := spec ->> 'pk';
    has_ver := (spec ->> 'ver')::boolean;
    if a.first_action = 'insert' then
      -- the import added it: take it away again
      execute format('delete from salon.%I where %I::text = $1', t, pk) using a.row_id;
    else
      target := a.first_before;
      execute format('select to_jsonb(t) from salon.%I t where t.%I::text = $1', t, pk) into cur using a.row_id;
      if cur is null then
        -- the import removed it: put it back whole (imported original included)
        if has_ver then
          target := target || jsonb_build_object('version', coalesce((target ->> 'version')::integer, 0) + 1, 'updated_by', (select auth.uid()), 'updated_at', now());
        end if;
        execute format('insert into salon.%I select * from jsonb_populate_record(null::salon.%I, $1)', t, t) using target;
      else
        -- the import changed it: put back the fields it changed, the imported original too. An object column keeps its
        -- stored key order (the audit log holds it as sorted JSON), so it is merged key by key rather than replaced.
        sets := '';
        for ccol in select e.key, e.value from jsonb_each(a.first_before) e
                    where e.value is distinct from (a.last_after -> e.key) and e.key <> all (array['id', 'version', 'updated_by', 'updated_at', pk]) loop
          if exists (select 1 from information_schema.columns c where c.table_schema = 'salon' and c.table_name = t and c.column_name = ccol.key and c.data_type = 'json')
             and jsonb_typeof(ccol.value) = 'object' and jsonb_typeof(cur -> ccol.key) = 'object' then
            execute format('select t.%I from salon.%I t where t.%I::text = $1', ccol.key, t, pk) into objval using a.row_id;
            objval := salon._json_drop(salon._json_merge(objval, ccol.value),
                                       array(select jk from jsonb_object_keys(cur -> ccol.key) jk where not (ccol.value ? jk)));
            sets := sets || format('%I = %L::json, ', ccol.key, objval::text);
          else
            sets := sets || format('%I = (jsonb_populate_record(null::salon.%I, %L::jsonb)).%I, ', ccol.key, t, jsonb_build_object(ccol.key, ccol.value), ccol.key);
          end if;
        end loop;
        execute format('update salon.%1$I t set %2$sversion = t.version + 1, updated_by = $2, updated_at = now() where t.%3$I::text = $1', t, sets, pk)
          using a.row_id, (select auth.uid());
      end if;
    end if;
    undone := undone + 1;
  end loop;
  perform set_config('salon.change', '', true);
  update salon.import_batches set undone_at = now(), undone_by = (select auth.uid()),
         undo_summary = jsonb_build_object('rows', undone, 'skipped', skipped, 'skippedRows', to_jsonb(stale))
  where id = p_batch;
  return jsonb_build_object('batch', p_batch, 'undone', undone, 'skipped', skipped);
end;
$$;
revoke all on function public.salon_undo_import(uuid, boolean) from public, anon;
grant execute on function public.salon_undo_import(uuid, boolean) to authenticated;

-- The imports so far (administrators).
create function public.salon_import_batches()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only a Leadership Hub administrator can see imports' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'at', b.created_at, 'by', (select p.display_name from app.profiles p where p.user_id = b.created_by),
                                                        'note', b.note, 'summary', b.summary, 'undoneAt', b.undone_at) order by b.created_at desc)
                   from salon.import_batches b), '[]'::jsonb);
end;
$$;
revoke all on function public.salon_import_batches() from public, anon;
grant execute on function public.salon_import_batches() to authenticated;
