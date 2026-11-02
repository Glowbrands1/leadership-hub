-- Salon Details: import, rebuild and the read endpoint.
--
-- salon.load_dataset(payload)   replaces the data with one dataset produced by
--                               tools/salon-import/make_dataset.py. Service role only.
-- salon.build_dataset()         rebuilds that dataset, in the shape and order the page
--                               uses. Runs with the caller's rights, so RLS applies.
-- public.salon_dataset()        the only entry point for people: requires a signed-in
--                               salon_viewer (or hub_admin), then returns build_dataset().

create function salon.load_dataset(payload json, source jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_import bigint;
begin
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

  insert into salon.room_equipment (salon_code, room_sort, sort, model, sn, time, variant, notes, installed, mfg, article)
  select s.key, r.ord, e.ord, e.value ->> 'model', e.value ->> 'sn', e.value ->> 'time', e.value ->> 'variant',
         e.value -> 'notes', e.value ->> 'installed', e.value ->> 'mfg', e.value ->> 'article'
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

revoke all on function salon.load_dataset(json, jsonb) from public, anon, authenticated;
grant execute on function salon.load_dataset(json, jsonb) to service_role;

-- Builds one JSON object from (key, value, keep) entries in the listed order.
-- Optional fields are left out when keep is false, exactly as in the source.
create function salon.entries(keys text[], vals json[], keep boolean[])
returns json
language sql
immutable
set search_path = ''
as $$
  select coalesce(json_object_agg(keys[i], vals[i] order by i) filter (where keep[i]), '{}'::json)
  from generate_subscripts(keys, 1) as i;
$$;

revoke all on function salon.entries(text[], json[], boolean[]) from public, anon;
grant execute on function salon.entries(text[], json[], boolean[]) to authenticated, service_role;

create function salon.build_dataset()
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
                    array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article'],
                    array[to_json(e.model), to_json(e.sn), to_json(e.time), to_json(e.variant), e.notes,
                          to_json(e.installed), to_json(e.mfg), to_json(e.article)],
                    array[true, true, true, true, true, e.installed is not null, e.mfg is not null, e.article is not null]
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

revoke all on function salon.build_dataset() from public, anon;
grant execute on function salon.build_dataset() to authenticated, service_role;

-- The page's single read call (supabase.rpc('salon_dataset')). Refuses anyone who is
-- not a signed-in salon viewer; RLS on every table is the second line of defence.
create function public.salon_dataset()
returns json
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select app.has_role('salon_viewer')) then
    raise exception 'Not authorized to read Salon Details' using errcode = '42501';
  end if;
  return salon.build_dataset();
end;
$$;

revoke all on function public.salon_dataset() from public, anon;
grant execute on function public.salon_dataset() to authenticated;
