-- Data gaps: typed notes, "mark resolved" for findings that cannot be recomputed, the stale-year setting and
-- the discrepancy register's actions. Forward-only; HVAC pattern (security definer, expected version,
-- 22023 messages, SL409/SL404, audited, history/restore through the generic functions).
--
--  * salon.manual_gap_notes (exists): add / edit / remove typed notes; they count as gaps.
--  * salon.gap_resolutions: a stored import finding (or one of Marissa's hand-written notes) that nobody can
--    recompute is marked resolved with a required note; it stops counting. Reopen = remove (restorable).
--  * salon.settings: stale_year (the Sheet-last-updated rule), changed by a hub_admin only.
--  * salon.discrepancies gains statuses confirmed/resolved and resolved_by/resolved_at/resolution_note;
--    public.salon_resolve_discrepancy records Confirm newer / Keep original / Mark disputed / Reopen, each with
--    a required note. Both source values stay exactly as imported.
--  * build_dataset gets one more trailing key, gapctx: the settings, the typed notes, the resolved findings and
--    the discrepancy resolution notes the page needs to compute the live gap list.

-- 1. Tables -------------------------------------------------------------------------------------------------
create table salon.settings (
  key            text primary key,
  value          jsonb not null,
  version        integer not null default 1,
  origin         text not null default 'import' check (origin in ('import', 'manual')),
  source_snapshot jsonb,
  updated_by     uuid,
  updated_at     timestamptz
);
-- computed_gaps: 'off' keeps the Gaps tabs exactly as the published page lists them; an administrator can turn the
-- rule-based gaps on (they are then worked out from the data as it is now).
insert into salon.settings (key, value) values ('stale_year', '"2026"'), ('computed_gaps', '"off"');

create table salon.gap_resolutions (
  id             uuid primary key default gen_random_uuid(),
  salon_code     text not null,  -- no foreign key: the baseline loader truncates salon.salons
  sort           integer not null,
  gap            text not null check (length(btrim(gap)) > 0),
  note           text not null check (length(btrim(note)) > 0),
  version        integer not null default 1,
  origin         text not null default 'import' check (origin in ('import', 'manual')),
  source_snapshot jsonb,
  updated_by     uuid,
  updated_at     timestamptz,
  unique (salon_code, sort),
  unique (salon_code, gap)
);

do $$
declare t text;
begin
  foreach t in array array['settings', 'gap_resolutions'] loop
    execute format('create trigger stamp_snapshot before insert on salon.%I for each row execute function salon.stamp_snapshot()', t);
    execute format('create trigger audit after insert or update or delete on salon.%I for each row execute function salon.audit()', t);
    execute format('alter table salon.%I enable row level security', t);
    execute format('revoke all on salon.%I from public, anon, authenticated', t);
    execute format('grant select on salon.%I to authenticated', t);
    execute format('grant all on salon.%I to service_role', t);
    execute format('create policy "salon viewers can read" on salon.%I for select to authenticated using ((select app.has_role(''salon_viewer'')))', t);
  end loop;
end
$$;

alter table salon.discrepancies
  add column resolved_by uuid,
  add column resolved_at timestamptz,
  add column resolution_note text;
alter table salon.discrepancies drop constraint discrepancies_status_check;
alter table salon.discrepancies add constraint discrepancies_status_check
  check (status in ('pending', 'disputed', 'stale', 'unconfirmed', 'confirmed', 'resolved'));

-- 2. Audit rows for the settings table have a text key (the audit function reads it); the loader guard knows the new tables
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
          coalesce(keys ->> 'id', keys ->> 'code', keys ->> 'salon_code', keys ->> 'model_key', keys ->> 'key', keys ->> 'n'),
          lower(tg_op),
          -- a removed record keeps everything, its imported original included, so it can come back whole
          case when tg_op = 'DELETE' then old_j else old_j - 'source_snapshot' end,
          new_j - 'source_snapshot',
          case when system then nullif(current_setting('salon.batch_id', true), '')::uuid end,
          k, ref);
  return null;
end;
$$;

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
      or exists (select 1 from salon.gap_resolutions)
      or exists (select 1 from salon.settings where version > 1)
      or exists (select 1 from app.audit_log)
    into edited;
  if edited and not force then
    raise exception 'Salon data has been edited in the Hub; refusing to overwrite it. Pass force => true to wipe it.'
      using errcode = '55000';
  end if;
  perform set_config('salon.bulk_load', 'on', true);
  truncate salon.manual_gap_notes, salon.gap_resolutions;
  new_import := salon.load_dataset_unchecked(payload, source);
  perform set_config('salon.bulk_load', 'off', true);
  update salon.imports set forced = (edited and force), loaded_by = (select auth.uid()) where id = new_import;
  return new_import;
end;
$$;

-- 3. Typed gap notes --------------------------------------------------------------------------------------------
create function public.salon_add_gap_note(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'text') then
    raise exception 'text cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> 'text' then
      raise exception 'Field % cannot be set on a new note', k using errcode = '22023';
    end if;
    perform salon._check_text('text', v, 300, true);
  end loop;
  if not exists (select 1 from salon.salons where code = p_code) then
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:manual_gap_notes:' || p_code));
  insert into salon.manual_gap_notes (salon_code, sort, text, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('manual_gap_notes', p_code), btrim(p_values ->> 'text'), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_gap_note(text, jsonb) from public, anon;
grant execute on function public.salon_add_gap_note(text, jsonb) to authenticated;

create function public.salon_update_gap_note(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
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
    if k <> 'text' then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
    perform salon._check_text('text', v, 300, true);
  end loop;
  update salon.manual_gap_notes n set
    text = btrim(p_changes ->> 'text'), version = n.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where n.id = p_id and n.version = p_expected_version
  returning n.id, n.version, n.updated_at into res;
  if not found then
    if exists (select 1 from salon.manual_gap_notes where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That note no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_gap_note(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_gap_note(uuid, integer, jsonb) to authenticated;

create function public.salon_remove_gap_note(p_id uuid, p_expected_version integer)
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
  delete from salon.manual_gap_notes where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.manual_gap_notes where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That note no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_gap_note(uuid, integer) from public, anon;
grant execute on function public.salon_remove_gap_note(uuid, integer) to authenticated;

-- 4. Mark a finding resolved / reopen it -------------------------------------------------------------------------
-- The finding must be one of the salon's stored findings (nothing else can be "resolved"); the note says why.
create function public.salon_resolve_gap(p_code text, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'gap') then
    raise exception 'gap is required' using errcode = '22023';
  end if;
  if not (p_values ? 'note') then
    raise exception 'note is required' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k = 'gap' then
      perform salon._check_text(k, v, 500, true);
    elsif k = 'note' then
      perform salon._check_text(k, v, 500, true);
    else
      raise exception 'Field % cannot be set on a resolution', k using errcode = '22023';
    end if;
  end loop;
  if not exists (select 1 from salon.data_gaps g where g.salon_code = p_code and g.item = btrim(p_values ->> 'gap')) then
    raise exception 'That finding is not in this salon''s stored findings' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:gap_resolutions:' || p_code));
  if exists (select 1 from salon.gap_resolutions r where r.salon_code = p_code and r.gap = btrim(p_values ->> 'gap')) then
    raise exception 'That finding is already marked resolved' using errcode = '22023';
  end if;
  insert into salon.gap_resolutions (salon_code, sort, gap, note, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('gap_resolutions', p_code), btrim(p_values ->> 'gap'), btrim(p_values ->> 'note'), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_resolve_gap(text, jsonb) from public, anon;
grant execute on function public.salon_resolve_gap(text, jsonb) to authenticated;

create function public.salon_reopen_gap(p_id uuid, p_expected_version integer)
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
  delete from salon.gap_resolutions where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.gap_resolutions where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That resolution no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_reopen_gap(uuid, integer) from public, anon;
grant execute on function public.salon_reopen_gap(uuid, integer) to authenticated;

-- 5. Settings (hub_admin only) -------------------------------------------------------------------------------------
create function public.salon_update_setting(p_key text, p_expected_version integer, p_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res record;
begin
  if not (select app.has_role('hub_admin')) then
    raise exception 'Only a Leadership Hub administrator can change settings' using errcode = '42501';
  end if;
  if p_key is null or p_key <> all (array['stale_year', 'computed_gaps']) then
    raise exception 'Setting % cannot be edited', coalesce(p_key, '(none)') using errcode = '22023';
  end if;
  if p_key = 'stale_year' and (jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^20[0-9]{2}$') then
    raise exception 'stale_year must be a year like 2026' using errcode = '22023';
  end if;
  if p_key = 'computed_gaps' and (jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') not in ('on', 'off')) then
    raise exception 'computed_gaps must be on or off' using errcode = '22023';
  end if;
  update salon.settings s set
    value = p_value, version = s.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where s.key = p_key and s.version = p_expected_version
  returning s.key, s.version, s.updated_at into res;
  if not found then
    if exists (select 1 from salon.settings where key = p_key) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That setting no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('key', res.key, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_setting(text, integer, jsonb) from public, anon;
grant execute on function public.salon_update_setting(text, integer, jsonb) to authenticated;

-- 6. The discrepancy register: Confirm newer / Keep original / Mark disputed / Reopen -------------------------------
create function public.salon_resolve_discrepancy(p_id text, p_expected_version integer, p_action text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_status text;
  cur record;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_action is null or p_action <> all (array['confirm_newer', 'keep_original', 'mark_disputed', 'reopen']) then
    raise exception 'action must be one of confirm_newer, keep_original, mark_disputed, reopen' using errcode = '22023';
  end if;
  perform salon._check_text('note', to_jsonb(p_note), 500, true);
  select status, version, source_snapshot into cur from salon.discrepancies where id = p_id;
  if cur.status is null then
    raise exception 'That item no longer exists' using errcode = 'SL404';
  end if;
  if cur.version <> p_expected_version then
    raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
  end if;
  new_status := case p_action
    when 'confirm_newer' then 'confirmed'
    when 'keep_original' then 'resolved'
    when 'mark_disputed' then 'disputed'
    else coalesce(nullif(cur.source_snapshot ->> 'status', ''), 'pending') end;
  if new_status in ('confirmed', 'resolved', 'disputed', 'pending', 'stale', 'unconfirmed') and new_status = cur.status and p_action <> 'mark_disputed' then
    raise exception 'That item is already %', new_status using errcode = '22023';
  end if;
  update salon.discrepancies d set
    status = new_status,
    resolution_note = btrim(p_note),
    resolved_by = case when p_action = 'reopen' then null else (select auth.uid()) end,
    resolved_at = case when p_action = 'reopen' then null else now() end,
    version = d.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where d.id = p_id and d.version = p_expected_version
  returning d.id, d.version, d.updated_at into res;
  if not found then
    raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_resolve_discrepancy(text, integer, text, text) from public, anon;
grant execute on function public.salon_resolve_discrepancy(text, integer, text, text) to authenticated;

-- 7. The page gets the context for its live gap list --------------------------------------------------------------------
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
      'manual_gap_notes', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.manual_gap_notes t), '{}'::json),
      'gap_resolutions', coalesce((select json_object_agg(t.id, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.gap_resolutions t), '{}'::json),
      'settings', coalesce((select json_object_agg(t.key, salon.row_meta(t.version, t.origin, t.updated_by, t.updated_at)) from salon.settings t), '{}'::json)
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
      'lease_documents', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select d.salon_code, json_agg(d.id order by d.sort) as ids from salon.lease_documents d group by d.salon_code) x
      ), '{}'::json),
      'lease_actions', coalesce((select json_agg(a.id order by a.sort) from salon.lease_actions a), '[]'::json),
      'billbacks', coalesce((select json_agg(b.id order by b.sort) from salon.billbacks b), '[]'::json),
      'fixtures', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select f.salon_code, json_agg(f.id order by f.sort) as ids from salon.fixtures f group by f.salon_code) x
      ), '{}'::json),
      'doors', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select d.salon_code, json_agg(d.id order by d.sort) as ids from salon.doors d group by d.salon_code) x
      ), '{}'::json),
      'legend_items', coalesce((
        select json_object_agg(x.salon_code, x.ids)
        from (select l.salon_code, json_agg(l.id order by l.sort) as ids from salon.legend_items l group by l.salon_code) x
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
    union all
    select 'gapctx', json_build_object(
      'settings', coalesce((select json_object_agg(s.key, s.value) from salon.settings s), '{}'::json),
      'notes', coalesce((select json_object_agg(x.salon_code, x.items) from (
         select n.salon_code, json_agg(json_build_object('id', n.id, 'text', n.text) order by n.sort) as items from salon.manual_gap_notes n group by n.salon_code) x), '{}'::json),
      'resolved', coalesce((select json_object_agg(x.salon_code, x.items) from (
         select r.salon_code, json_agg(json_build_object('id', r.id, 'gap', r.gap, 'note', r.note, 'by', r.updated_by, 'at', r.updated_at) order by r.sort) as items
         from salon.gap_resolutions r group by r.salon_code) x), '{}'::json),
      'discrepancies', coalesce((select json_object_agg(d.id, json_build_object('note', d.resolution_note, 'by', d.resolved_by, 'at', d.resolved_at))
                                   from salon.discrepancies d where d.resolution_note is not null), '{}'::json)
    ), 1000002
  ) as k (key, value, ord);
$$;

-- 8. History / restore / revert / restore-record / removed list know notes, resolutions and discrepancies ------------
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
          or (p_table = 'salons' and e.key = 'sqft') then 'null'::jsonb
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes']) then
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
  global boolean;
  taken boolean;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'gap_resolutions']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks', 'manual_gap_notes', 'gap_resolutions']) then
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
                        else concat_ws(' · ',
                               (select 'Rm ' || r.room_id from salon.rooms r where r.salon_code = p_salon_code and r.sort = (d.before ->> 'room_sort')::integer and r.room_id is not null),
                               (select m.short from salon.equipment_models m where m.model_key = d.before ->> 'model'),
                               nullif(d.before ->> 'sn', '')) end)
           order by d.id desc)
    from (
      select distinct on (a.row_id) a.*
      from app.audit_log a
      where a.table_name = p_table and a.action = 'delete' and (p_table in ('lease_actions', 'billbacks') or a.before ->> 'salon_code' = p_salon_code)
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
  ), '[]'::jsonb);
end;
$$;
