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


-- 0. The asset tag some beds carry (Marissa's page has one: Rm 4 at Liberty), and a loader that
--    never drops a field silently. -------------------------------------------------------------
alter table salon.room_equipment add column asset text;

-- Fails loudly on any field the Hub does not know, with its path, so a silent drop cannot happen.
create function salon._assert_keys(p_path text, p_obj json, p_allowed text[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
begin
  if p_obj is null or json_typeof(p_obj) <> 'object' then
    return;
  end if;
  for k in select json_object_keys(p_obj) loop
    if k <> all (p_allowed) then
      raise exception 'Unknown field "%" at % (the Hub would drop it; add it to the schema first)', k, p_path using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function salon._assert_keys(text, json, text[]) from public, anon, authenticated;

create function salon._check_dataset_keys(payload json)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  s record; r record; x record; l record;
  room_keys text[] := array['id', 'x', 'y', 'w', 'h', 'level', 'label', 'equip', 'inactive', 'standUp', 'dims', 'mapLabel'];
begin
  perform salon._assert_keys('$', payload, array['MODELS', 'SALONS', 'LEASES', 'ACTIONS', 'BILLBACKS', 'LEASE_META', 'HUB']);
  for x in select key, value from json_each(payload -> 'MODELS') loop
    perform salon._assert_keys('MODELS.' || x.key, x.value, array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lampNote']);
  end loop;
  for s in select key, value from json_each(payload -> 'SALONS') loop
    perform salon._assert_keys('SALONS.' || s.key, s.value,
      array['code', 'state', 'name', 'brandCode', 'phone', 'address', 'asOf', 'sqft', 'sheet', 'rooms', 'fixtures', 'doors', 'removed',
            'removedNote', 'hvac', 'tv', 'legend', 'fixCounts', 'gaps', 'baselineGaps', 'leaseMinTons']);
    perform salon._assert_keys('SALONS.' || s.key || '.tv', s.value -> 'tv', array['counter', 'lobby', 'note']);
    for r in select value, ord - 1 as i from json_array_elements(s.value -> 'rooms') with ordinality as t (value, ord) loop
      perform salon._assert_keys('SALONS.' || s.key || '.rooms[' || r.i || ']', r.value, room_keys || array['baseline']);
      perform salon._assert_keys('SALONS.' || s.key || '.rooms[' || r.i || '].baseline', r.value -> 'baseline', room_keys);
      for x in select value, ord - 1 as i from json_array_elements(coalesce(r.value -> 'equip', '[]'::json)) with ordinality as t (value, ord) loop
        perform salon._assert_keys('SALONS.' || s.key || '.rooms[' || r.i || '].equip[' || x.i || ']', x.value,
          array['model', 'sn', 'time', 'variant', 'notes', 'asset', 'installed', 'mfg', 'article']);
      end loop;
    end loop;
    for x in select value, ord - 1 as i from json_array_elements(s.value -> 'fixtures') with ordinality as t (value, ord) loop
      perform salon._assert_keys('SALONS.' || s.key || '.fixtures[' || x.i || ']', x.value, array['key', 'what', 'x', 'y', 'inside']);
    end loop;
    for x in select value, ord - 1 as i from json_array_elements(s.value -> 'doors') with ordinality as t (value, ord) loop
      perform salon._assert_keys('SALONS.' || s.key || '.doors[' || x.i || ']', x.value, array['label', 'x', 'y', 'w', 'h']);
    end loop;
    for x in select value, ord - 1 as i from json_array_elements(s.value -> 'removed') with ordinality as t (value, ord) loop
      perform salon._assert_keys('SALONS.' || s.key || '.removed[' || x.i || ']', x.value, array['rm', 'sn', 'note', 'level']);
    end loop;
    for x in select value, ord - 1 as i from json_array_elements(s.value -> 'hvac') with ordinality as t (value, ord) loop
      perform salon._assert_keys('SALONS.' || s.key || '.hvac[' || x.i || ']', x.value,
        array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel', 'where', 'mfg', 'age', 'installed', 'retired', 'retiredDate']);
    end loop;
  end loop;
  for l in select key, value from json_each(payload -> 'LEASES') loop
    perform salon._assert_keys('LEASES.' || l.key, l.value,
      array['location', 'landlord', 'expires', 'options', 'noticeDeadline', 'status', 'requiredAction', 'owner', 'center', 'landlordFull', 'hvacLease',
            'share', 'termNote', 'optionsNote', 'cam', 'directory', 'service', 'quick', 'documents']);
  end loop;
  for x in select value, ord - 1 as i from json_array_elements(payload -> 'ACTIONS') with ordinality as t (value, ord) loop
    perform salon._assert_keys('ACTIONS[' || x.i || ']', x.value, array['n', 'action', 'location', 'codes', 'why', 'owner', 'due', 'status']);
  end loop;
  for x in select value, ord - 1 as i from json_array_elements(payload -> 'BILLBACKS') with ordinality as t (value, ord) loop
    perform salon._assert_keys('BILLBACKS[' || x.i || ']', x.value, array['code', 'store', 'what', 'low', 'high', 'who', 'status', 'notes']);
  end loop;
  perform salon._assert_keys('LEASE_META', payload -> 'LEASE_META', array['source', 'folder']);
  perform salon._assert_keys('HUB', payload -> 'HUB', array['generatedAt', 'live', 'baseline', 'differences', 'discrepancies']);
  for x in select value, ord - 1 as i from json_array_elements(payload -> 'HUB' -> 'discrepancies') with ordinality as t (value, ord) loop
    perform salon._assert_keys('HUB.discrepancies[' || x.i || ']', x.value,
      array['id', 'area', 'status', 'title', 'documents', 'hvacTags', 'salons', 'actions', 'rooms', 'serials', 'original', 'newer', 'evidence', 'handling', 'confirmWith']);
  end loop;
end;
$$;
revoke all on function salon._check_dataset_keys(json) from public, anon, authenticated;

-- The loader and the rebuild now carry asset (same position as in the source: after notes).
create or replace function salon.load_dataset_unchecked(payload json, source jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_import bigint;
begin
  perform salon._check_dataset_keys(payload);
  truncate salon.discrepancy_links, salon.discrepancies, salon.billbacks, salon.lease_actions,
           salon.lease_documents, salon.leases, salon.data_gaps, salon.legend_items, salon.doors,
           salon.fixtures, salon.removed_beds, salon.hvac_units, salon.room_equipment, salon.rooms,
           salon.salons, salon.equipment_models, salon.dataset_meta;

  insert into salon.equipment_models (model_key, sort, name, short, maker, level, time, total, lamps, lamp_note)
  select m.key, m.ord, m.value ->> 'name', m.value ->> 'short', m.value ->> 'maker', m.value ->> 'level',
         m.value ->> 'time', (m.value ->> 'total')::integer, m.value -> 'lamps', m.value ->> 'lampNote'
  from json_each(payload -> 'MODELS') with ordinality as m (key, value, ord);

  insert into salon.salons (code, sort, state, name, brand_code, phone, address, as_of, sqft, sheet,
                            removed_note, tv, fix_counts, baseline_gaps, lease_min_tons)
  select s.key, s.ord, s.value ->> 'state', s.value ->> 'name', s.value ->> 'brandCode', s.value ->> 'phone',
         s.value ->> 'address', s.value ->> 'asOf', s.value ->> 'sqft', s.value ->> 'sheet', s.value ->> 'removedNote',
         s.value -> 'tv', s.value -> 'fixCounts', s.value -> 'baselineGaps', s.value -> 'leaseMinTons'
  from json_each(payload -> 'SALONS') with ordinality as s (key, value, ord);

  insert into salon.rooms (salon_code, sort, room_id, x, y, w, h, level, label, equip_present, inactive,
                           stand_up, dims, map_label, baseline)
  select s.key, r.ord, r.value ->> 'id', (r.value ->> 'x')::numeric, (r.value ->> 'y')::numeric,
         (r.value ->> 'w')::numeric, (r.value ->> 'h')::numeric, r.value ->> 'level', r.value ->> 'label',
         r.value -> 'equip' is not null, (r.value ->> 'inactive')::boolean, (r.value ->> 'standUp')::boolean,
         r.value ->> 'dims', r.value ->> 'mapLabel', r.value -> 'baseline'
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'rooms') with ordinality as r (value, ord);

  insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, asset)
  select s.key, r.ord, e.ord, e.value ->> 'model', e.value ->> 'sn', e.value ->> 'time', e.value ->> 'variant',
         e.value -> 'notes', e.value ->> 'installed', e.value ->> 'mfg', e.value ->> 'article', e.value ->> 'asset'
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'rooms') with ordinality as r (value, ord)
  cross join lateral json_array_elements(coalesce(r.value -> 'equip', '[]'::json)) with ordinality as e (value, ord);

  insert into salon.hvac_units (salon_code, sort, tag, pos, make, model, tons, style, sn, type, duct, fuel,
                                location_note, mfg, age, installed, retired, retired_date)
  select s.key, u.ord, u.value ->> 'tag', u.value ->> 'pos', u.value ->> 'make', u.value ->> 'model', u.value -> 'tons',
         u.value ->> 'style', u.value ->> 'sn', u.value ->> 'type', u.value ->> 'duct', u.value ->> 'fuel',
         u.value ->> 'where', u.value ->> 'mfg', (u.value ->> 'age')::integer, u.value ->> 'installed',
         (u.value ->> 'retired')::boolean, u.value ->> 'retiredDate'
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'hvac') with ordinality as u (value, ord);

  insert into salon.removed_beds (salon_code, sort, rm, sn, note, level)
  select s.key, x.ord, x.value ->> 'rm', x.value ->> 'sn', x.value ->> 'note', x.value ->> 'level'
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'removed') with ordinality as x (value, ord);

  insert into salon.fixtures (salon_code, sort, fixture_key, what, x, y, inside)
  select s.key, f.ord, f.value ->> 'key', f.value ->> 'what', (f.value ->> 'x')::numeric, (f.value ->> 'y')::numeric,
         (f.value ->> 'inside')::boolean
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'fixtures') with ordinality as f (value, ord);

  insert into salon.doors (salon_code, sort, label, x, y, w, h)
  select s.key, d.ord, d.value ->> 'label', (d.value ->> 'x')::numeric, (d.value ->> 'y')::numeric,
         (d.value ->> 'w')::numeric, (d.value ->> 'h')::numeric
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements(s.value -> 'doors') with ordinality as d (value, ord);

  insert into salon.legend_items (salon_code, sort, item)
  select s.key, i.ord, i.value
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements_text(s.value -> 'legend') with ordinality as i (value, ord);

  insert into salon.data_gaps (salon_code, sort, item)
  select s.key, i.ord, i.value
  from json_each(payload -> 'SALONS') as s (key, value)
  cross join lateral json_array_elements_text(s.value -> 'gaps') with ordinality as i (value, ord);

  insert into salon.leases (salon_code, sort, location, landlord, expires, options, notice_deadline, status,
                            required_action, owner, center, landlord_full, hvac_lease, share, term_note,
                            options_note, cam, directory, service, quick)
  select l.key, l.ord, l.value ->> 'location', l.value ->> 'landlord', l.value ->> 'expires', l.value ->> 'options',
         l.value ->> 'noticeDeadline', l.value ->> 'status', l.value ->> 'requiredAction', l.value ->> 'owner',
         l.value ->> 'center', l.value ->> 'landlordFull', l.value -> 'hvacLease', l.value ->> 'share',
         l.value ->> 'termNote', l.value ->> 'optionsNote', l.value -> 'cam', l.value -> 'directory',
         l.value -> 'service', l.value -> 'quick'
  from json_each(payload -> 'LEASES') with ordinality as l (key, value, ord);

  insert into salon.lease_documents (salon_code, sort, file_name)
  select l.key, f.ord, f.value
  from json_each(payload -> 'LEASES') as l (key, value)
  cross join lateral json_array_elements_text(l.value -> 'documents') with ordinality as f (value, ord);

  insert into salon.lease_actions (n, sort, action, location, codes, why, owner, due, status)
  select (a.value ->> 'n')::integer, a.ord, a.value ->> 'action', a.value ->> 'location', a.value -> 'codes',
         a.value ->> 'why', a.value ->> 'owner', a.value ->> 'due', a.value ->> 'status'
  from json_array_elements(payload -> 'ACTIONS') with ordinality as a (value, ord);

  insert into salon.billbacks (sort, code, store, what, low, high, who, status, notes)
  select b.ord, b.value ->> 'code', b.value ->> 'store', b.value ->> 'what', (b.value ->> 'low')::numeric,
         (b.value ->> 'high')::numeric, b.value ->> 'who', b.value ->> 'status', b.value ->> 'notes'
  from json_array_elements(payload -> 'BILLBACKS') with ordinality as b (value, ord);

  insert into salon.discrepancies (id, sort, area, status, title, original, newer, evidence, handling, confirm_with)
  select d.value ->> 'id', d.ord, d.value ->> 'area', d.value ->> 'status', d.value ->> 'title', d.value ->> 'original',
         d.value ->> 'newer', d.value ->> 'evidence', d.value ->> 'handling', d.value ->> 'confirmWith'
  from json_array_elements(payload -> 'HUB' -> 'discrepancies') with ordinality as d (value, ord);

  insert into salon.discrepancy_links (discrepancy_id, kind, sort, value, salon_code, room_id, file_name, action_n)
  select d.value ->> 'id', k.kind, x.ord,
         case when k.kind in ('salons', 'serials', 'hvacTags') then x.value #>> '{}' end,
         case when k.kind in ('rooms', 'documents') then x.value ->> 'salon' end,
         case when k.kind = 'rooms' then x.value ->> 'room' end,
         case when k.kind = 'documents' then x.value ->> 'file' end,
         case when k.kind = 'actions' then (x.value #>> '{}')::integer end
  from json_array_elements(payload -> 'HUB' -> 'discrepancies') as d (value)
  cross join (values ('documents'), ('hvacTags'), ('salons'), ('actions'), ('rooms'), ('serials')) as k (kind)
  cross join lateral json_array_elements(coalesce(d.value -> k.kind, '[]'::json)) with ordinality as x (value, ord);

  insert into salon.imports (dataset_sha256, live_sha256, live_version, live_published_approx, baseline_sha256,
                             baseline_packaged, counts)
  select encode(sha256(convert_to(payload::text, 'UTF8')), 'hex'),
         source ->> 'liveSha256', source ->> 'liveVersion', source ->> 'livePublishedApprox',
         source ->> 'baselineSha256', source ->> 'baselinePackaged',
         jsonb_build_object(
           'salons', (select count(*) from salon.salons),
           'rooms', (select count(*) from salon.rooms),
           'roomsWithBaseline', (select count(*) from salon.rooms where baseline is not null),
           'equipment', (select count(*) from salon.room_equipment),
           'hvacUnits', (select count(*) from salon.hvac_units),
           'removedBeds', (select count(*) from salon.removed_beds),
           'fixtures', (select count(*) from salon.fixtures),
           'doors', (select count(*) from salon.doors),
           'legendItems', (select count(*) from salon.legend_items),
           'dataGaps', (select count(*) from salon.data_gaps),
           'equipmentModels', (select count(*) from salon.equipment_models),
           'leases', (select count(*) from salon.leases),
           'leaseDocuments', (select count(*) from salon.lease_documents),
           'leaseActions', (select count(*) from salon.lease_actions),
           'billbacks', (select count(*) from salon.billbacks),
           'discrepancies', (select count(*) from salon.discrepancies),
           'discrepancyLinks', (select count(*) from salon.discrepancy_links)
         )
  returning id into new_import;

  insert into salon.dataset_meta (import_id, generated_at, live, baseline, differences, lease_source, lease_folder)
  values (new_import, payload -> 'HUB' ->> 'generatedAt', payload -> 'HUB' -> 'live', payload -> 'HUB' -> 'baseline',
          payload -> 'HUB' -> 'differences', payload -> 'LEASE_META' ->> 'source', payload -> 'LEASE_META' ->> 'folder');

  return new_import;
end;
$$;

create or replace function salon.build_dataset_core()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'MODELS', coalesce((
      select json_object_agg(m.model_key, salon.entries(
        array['name', 'short', 'maker', 'level', 'time', 'total', 'lamps', 'lampNote'],
        array[to_json(m.name), to_json(m.short), to_json(m.maker), to_json(m.level), to_json(m.time),
              to_json(m.total), m.lamps, to_json(m.lamp_note)],
        array[true, true, true, true, true, m.total is not null, true, m.lamp_note is not null]
      ) order by m.sort)
      from salon.equipment_models m), '{}'::json),

    'SALONS', coalesce((
      select json_object_agg(s.code, salon.entries(
        array['code', 'state', 'name', 'brandCode', 'phone', 'address', 'asOf', 'sqft', 'sheet', 'rooms', 'fixtures',
              'doors', 'removed', 'removedNote', 'hvac', 'tv', 'legend', 'fixCounts', 'gaps', 'baselineGaps', 'leaseMinTons'],
        array[
          to_json(s.code), to_json(s.state), to_json(s.name), to_json(s.brand_code), to_json(s.phone),
          to_json(s.address), to_json(s.as_of), to_json(s.sqft), to_json(s.sheet),
          coalesce((
            select json_agg(salon.entries(
              array['id', 'x', 'y', 'w', 'h', 'level', 'label', 'equip', 'inactive', 'standUp', 'dims', 'mapLabel', 'baseline'],
              array[
                to_json(r.room_id), to_json(r.x), to_json(r.y), to_json(r.w), to_json(r.h), to_json(r.level),
                to_json(r.label),
                coalesce((
                  select json_agg(salon.entries(
                    array['model', 'sn', 'time', 'variant', 'notes', 'asset', 'installed', 'mfg', 'article'],
                    array[to_json(e.model), to_json(e.sn), to_json(e.time), to_json(e.variant), e.notes, to_json(e.asset),
                          to_json(e.installed), to_json(e.mfg), to_json(e.article)],
                    array[true, true, true, true, true, e.asset is not null, e.installed is not null, e.mfg is not null, e.article is not null]
                  ) order by e.sort)
                  from salon.room_equipment e
                  where e.salon_code = r.salon_code and e.room_sort = r.sort), '[]'::json),
                to_json(r.inactive), to_json(r.stand_up), to_json(r.dims), to_json(r.map_label), r.baseline
              ],
              array[true, true, true, true, true, true, r.label is not null, r.equip_present, r.inactive is not null,
                    r.stand_up is not null, r.dims is not null, r.map_label is not null, r.baseline is not null]
            ) order by r.sort)
            from salon.rooms r where r.salon_code = s.code), '[]'::json),
          coalesce((
            select json_agg(json_build_object('key', f.fixture_key, 'what', f.what, 'x', f.x, 'y', f.y, 'inside', f.inside)
                            order by f.sort)
            from salon.fixtures f where f.salon_code = s.code), '[]'::json),
          coalesce((
            select json_agg(json_build_object('label', d.label, 'x', d.x, 'y', d.y, 'w', d.w, 'h', d.h) order by d.sort)
            from salon.doors d where d.salon_code = s.code), '[]'::json),
          coalesce((
            select json_agg(json_build_object('rm', b.rm, 'sn', b.sn, 'note', b.note, 'level', b.level) order by b.sort)
            from salon.removed_beds b where b.salon_code = s.code), '[]'::json),
          to_json(s.removed_note),
          coalesce((
            select json_agg(json_build_object(
              'tag', u.tag, 'pos', u.pos, 'make', u.make, 'model', u.model, 'tons', u.tons, 'style', u.style, 'sn', u.sn,
              'type', u.type, 'duct', u.duct, 'fuel', u.fuel, 'where', u.location_note, 'mfg', u.mfg, 'age', u.age,
              'installed', u.installed, 'retired', u.retired, 'retiredDate', u.retired_date
            ) order by u.sort)
            from salon.hvac_units u where u.salon_code = s.code), '[]'::json),
          s.tv,
          coalesce((select json_agg(i.item order by i.sort) from salon.legend_items i where i.salon_code = s.code), '[]'::json),
          s.fix_counts,
          coalesce((select json_agg(g.item order by g.sort) from salon.data_gaps g where g.salon_code = s.code), '[]'::json),
          s.baseline_gaps,
          s.lease_min_tons
        ],
        array[true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true,
              true, s.baseline_gaps is not null, s.lease_min_tons is not null]
      ) order by s.sort)
      from salon.salons s), '{}'::json),

    'LEASES', coalesce((
      select json_object_agg(l.salon_code, json_build_object(
        'location', l.location, 'landlord', l.landlord, 'expires', l.expires, 'options', l.options,
        'noticeDeadline', l.notice_deadline, 'status', l.status, 'requiredAction', l.required_action,
        'owner', l.owner, 'center', l.center, 'landlordFull', l.landlord_full, 'hvacLease', l.hvac_lease,
        'share', l.share, 'termNote', l.term_note, 'optionsNote', l.options_note, 'cam', l.cam,
        'directory', l.directory, 'service', l.service, 'quick', l.quick,
        'documents', coalesce((
          select json_agg(f.file_name order by f.sort) from salon.lease_documents f where f.salon_code = l.salon_code
        ), '[]'::json)
      ) order by l.sort)
      from salon.leases l), '{}'::json),

    'ACTIONS', coalesce((
      select json_agg(json_build_object(
        'n', a.n, 'action', a.action, 'location', a.location, 'codes', a.codes, 'why', a.why, 'owner', a.owner,
        'due', a.due, 'status', a.status
      ) order by a.sort)
      from salon.lease_actions a), '[]'::json),

    'BILLBACKS', coalesce((
      select json_agg(json_build_object(
        'code', b.code, 'store', b.store, 'what', b.what, 'low', b.low, 'high', b.high, 'who', b.who,
        'status', b.status, 'notes', b.notes
      ) order by b.sort)
      from salon.billbacks b), '[]'::json),

    'LEASE_META', (select json_build_object('source', m.lease_source, 'folder', m.lease_folder) from salon.dataset_meta m),

    'HUB', (
      select json_build_object(
        'generatedAt', m.generated_at,
        'live', m.live,
        'baseline', m.baseline,
        'differences', m.differences,
        'discrepancies', coalesce((
          select json_agg(salon.entries(
            array['id', 'area', 'status', 'title', 'documents', 'hvacTags', 'salons', 'actions', 'rooms', 'serials',
                  'original', 'newer', 'evidence', 'handling', 'confirmWith'],
            array[
              to_json(d.id), to_json(d.area), to_json(d.status), to_json(d.title),
              (select json_agg(json_build_object('salon', k.salon_code, 'file', k.file_name) order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'documents'),
              (select json_agg(k.value order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'hvacTags'),
              (select json_agg(k.value order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'salons'),
              (select json_agg(k.action_n order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'actions'),
              (select json_agg(json_build_object('salon', k.salon_code, 'room', k.room_id) order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'rooms'),
              (select json_agg(k.value order by k.sort)
                 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'serials'),
              to_json(d.original), to_json(d.newer), to_json(d.evidence), to_json(d.handling), to_json(d.confirm_with)
            ],
            array[
              true, true, true, true,
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'documents'),
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'hvacTags'),
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'salons'),
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'actions'),
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'rooms'),
              exists (select 1 from salon.discrepancy_links k where k.discrepancy_id = d.id and k.kind = 'serials'),
              true, true, true, true, true
            ]
          ) order by d.sort)
          from salon.discrepancies d), '[]'::json)
      )
      from salon.dataset_meta m
    )
  );
$$;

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
  allowed text[] := array['model', 'sn', 'time', 'variant', 'notes', 'asset', 'installed', 'mfg', 'article'];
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
    asset      = case when p_changes ? 'asset' then nullif(btrim(p_changes ->> 'asset'), '') else b.asset end,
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
  allowed text[] := array['model', 'sn', 'time', 'variant', 'notes', 'asset', 'installed', 'mfg', 'article'];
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
  insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, asset, origin, updated_by, updated_at)
  values (rm.salon_code, rm.sort, nxt, btrim(p_values ->> 'model'), btrim(coalesce(p_values ->> 'sn', '')), btrim(coalesce(p_values ->> 'time', '')),
          btrim(coalesce(p_values ->> 'variant', '')), case when p_values ? 'notes' then salon._clean_notes(p_values -> 'notes') else '[]'::json end,
          nullif(btrim(p_values ->> 'installed'), ''), nullif(btrim(p_values ->> 'mfg'), ''), nullif(btrim(p_values ->> 'article'), ''),
          nullif(btrim(p_values ->> 'asset'), ''), 'manual', (select auth.uid()), now())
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
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset']))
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
    insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article, asset,
                                      id, version, origin, source_snapshot, updated_by, updated_at)
    values (b.salon_code, b.room_sort, b.sort, b.model, b.sn, b.time, b.variant, b.notes, b.installed, b.mfg, b.article, b.asset,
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
