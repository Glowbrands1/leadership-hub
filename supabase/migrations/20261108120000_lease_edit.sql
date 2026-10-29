-- Lease: the lease facts of each salon, its document list (names), the action register and the
-- billbacks, with history and restore. Forward-only; HVAC pattern throughout (security definer,
-- salon_editor check, expected version, per-field 22023 messages, SL409/SL404, audited, origin 'manual'
-- on adds, replies {id|code, version, updated_at}).
--
--  * public.salon_update_lease(p_code, ...) edits the lease row; the five nested objects (hvac_lease, cam,
--    directory, service, quick) are edited key by key under flat names (hvac_maintains, cam_cap, ...) and
--    rebuilt with their key order kept. A lease is identified by its salon code (there is one per salon).
--  * lease documents are file names only: add / rename / remove; a name listed in the discrepancy register
--    cannot be renamed or removed until that item is dealt with.
--  * actions and billbacks are portfolio-wide rows. An action keeps its number n for good (new numbers are
--    never reused) and one named in the register cannot be removed. Dates are yyyy-mm-dd or blank.
--  * long lease text may contain line breaks (they are in the source files); everything else may not.

create function salon._check_text_ml(k text, v jsonb, p_max integer, p_required boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text;
begin
  if jsonb_typeof(v) <> 'string' then
    raise exception '% must be text', k using errcode = '22023';
  end if;
  t := btrim(v #>> '{}');
  if length(t) > p_max then
    raise exception '% is too long (at most % characters)', k, p_max using errcode = '22023';
  end if;
  if regexp_replace(t, '[\n\r\t]', '', 'g') ~ '[[:cntrl:]]' then
    raise exception '% cannot contain control characters', k using errcode = '22023';
  end if;
  if p_required and t = '' then
    raise exception '% cannot be blank', k using errcode = '22023';
  end if;
end;
$$;
revoke all on function salon._check_text_ml(text, jsonb, integer, boolean) from public, anon, authenticated;

create function salon._check_date(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text;
begin
  if jsonb_typeof(v) <> 'string' then
    raise exception '% must be text', k using errcode = '22023';
  end if;
  t := btrim(v #>> '{}');
  if t = '' then
    return;
  end if;
  begin
    if t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(t::date, 'YYYY-MM-DD') <> t then
      raise exception 'bad';
    end if;
  exception when others then
    raise exception '% must be a date like 2027-06-30, or blank', k using errcode = '22023';
  end;
end;
$$;
revoke all on function salon._check_date(text, jsonb) from public, anon, authenticated;

-- A list of text lines (hvac gaps) or of salon codes.
create function salon._check_list(k text, v jsonb, p_items integer, p_max integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) <> 'array' or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string') then
    raise exception '% must be a list of text', k using errcode = '22023';
  end if;
  if jsonb_array_length(v) > p_items then
    raise exception '% has too many items (at most %)', k, p_items using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements_text(v) e where length(btrim(e)) > p_max) then
    raise exception '% has an item longer than % characters', k, p_max using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements_text(v) e where regexp_replace(e, '[\n\r\t]', '', 'g') ~ '[[:cntrl:]]') then
    raise exception '% cannot contain control characters', k using errcode = '22023';
  end if;
end;
$$;
revoke all on function salon._check_list(text, jsonb, integer, integer) from public, anon, authenticated;

create function salon._clean_list(p_list jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce((select jsonb_agg(btrim(e)) from jsonb_array_elements_text(p_list) e where btrim(e) <> ''), '[]'::jsonb);
$$;
revoke all on function salon._clean_list(jsonb) from public, anon, authenticated;

-- Replace some keys of a json object, keeping its key order.
create function salon._json_merge(p_obj json, p_upd jsonb)
returns json
language sql
immutable
set search_path = ''
as $$
  -- keys already in the object are replaced in place; keys it does not have yet are appended
  select coalesce(json_object_agg(x.key, x.value order by x.ord), '{}'::json)
  from (
    select c.key, case when p_upd ? c.key then (p_upd -> c.key)::json else c.value end as value, c.ord::integer as ord
    from json_each(p_obj) with ordinality as c (key, value, ord)
    union all
    select u.key, u.value::json, 1000000 + u.ord::integer
    from jsonb_each(p_upd) with ordinality as u (key, value, ord)
    where not exists (select 1 from json_each(p_obj) o where o.key = u.key)
  ) x;
$$;
revoke all on function salon._json_merge(json, jsonb) from public, anon, authenticated;

create function salon._lease_map()
returns table (rpc_key text, col text, jkey text, is_list boolean)
language sql
immutable
set search_path = ''
as $$
  select * from (values
    ('hvac_maintains', 'hvac_lease', 'maintains', false), ('hvac_repairs', 'hvac_lease', 'repairs', false), ('hvac_replaces', 'hvac_lease', 'replaces', false),
    ('hvac_cost_paid_by', 'hvac_lease', 'costPaidBy', false), ('hvac_cap', 'hvac_lease', 'cap', false), ('hvac_frequency', 'hvac_lease', 'frequency', false),
    ('hvac_governing', 'hvac_lease', 'governing', false), ('hvac_gaps', 'hvac_lease', 'gaps', true),
    ('cam_structure', 'cam', 'structure', false), ('cam_share', 'cam', 'share', false), ('cam_cap', 'cam', 'cap', false), ('cam_admin_fee', 'cam', 'adminFee', false),
    ('cam_roof_in_cam', 'cam', 'roofInCam', false), ('cam_exclusions', 'cam', 'exclusions', false), ('cam_audit', 'cam', 'audit', false),
    ('cam_objection', 'cam', 'objection', false), ('cam_risk', 'cam', 'risk', false),
    ('dir_landlord_of_record', 'directory', 'landlordOfRecord', false), ('dir_chain', 'directory', 'chain', false), ('dir_manager', 'directory', 'manager', false),
    ('dir_issues', 'directory', 'issues', false), ('dir_priority', 'directory', 'priority', false),
    ('svc_contract', 'service', 'contract', false), ('svc_cadence', 'service', 'cadence', false), ('svc_reporting', 'service', 'reporting', false), ('svc_risk', 'service', 'risk', false),
    ('quick_service', 'quick', 'service', false), ('quick_replacement', 'quick', 'replacement', false), ('quick_limit', 'quick', 'limit', false),
    ('quick_required', 'quick', 'required', false), ('quick_call_first', 'quick', 'callFirst', false), ('quick_ends', 'quick', 'ends', false)
  ) as v (rpc_key, col, jkey, is_list);
$$;
revoke all on function salon._lease_map() from public, anon, authenticated;

-- 1. The lease -----------------------------------------------------------------------------------------------
create function public.salon_update_lease(p_code text, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  scalars text[] := array['location', 'landlord', 'expires', 'options', 'notice_deadline', 'status', 'required_action', 'owner', 'center',
                          'landlord_full', 'share', 'term_note', 'options_note'];
  -- Only long text may hold line breaks; every short field is a single line.
  multiline text[] := array['options', 'options_note', 'term_note', 'required_action', 'quick_limit', 'quick_required', 'quick_call_first',
                            'hvac_maintains', 'hvac_repairs', 'hvac_replaces', 'hvac_cost_paid_by', 'hvac_cap', 'hvac_frequency', 'hvac_governing',
                            'cam_structure', 'cam_cap', 'cam_exclusions', 'cam_audit', 'cam_objection', 'cam_risk', 'dir_chain', 'dir_issues',
                            'svc_contract', 'svc_reporting', 'svc_risk'];
  limits jsonb := '{"location":80,"landlord":120,"options":400,"status":40,"required_action":600,"owner":80,"center":120,"landlord_full":200,"share":120,"term_note":1000,"options_note":1000}';
  k text;
  v jsonb;
  m record;
  nested jsonb := '{}'::jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_changes) loop
    select * into m from salon._lease_map() x where x.rpc_key = k;
    if m.rpc_key is not null then
      if m.is_list then
        perform salon._check_list(k, v, 30, 600);
        nested := nested || jsonb_build_object(m.col, coalesce(nested -> m.col, '{}'::jsonb) || jsonb_build_object(m.jkey, salon._clean_list(v)));
      else
        if k = any (multiline) then
          perform salon._check_text_ml(k, v, 1000, false);
        else
          perform salon._check_text(k, v, 1000, false);
        end if;
        nested := nested || jsonb_build_object(m.col, coalesce(nested -> m.col, '{}'::jsonb) || jsonb_build_object(m.jkey, to_jsonb(btrim(v #>> '{}'))));
      end if;
    elsif k = any (scalars) then
      if k in ('expires', 'notice_deadline') then
        perform salon._check_date(k, v);
      else
        if k = any (multiline) then
          perform salon._check_text_ml(k, v, (limits ->> k)::integer, false);
        else
          perform salon._check_text(k, v, (limits ->> k)::integer, k in ('location', 'landlord'));
        end if;
      end if;
    else
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
  end loop;

  update salon.leases l set
    location        = case when p_changes ? 'location' then btrim(p_changes ->> 'location') else l.location end,
    landlord        = case when p_changes ? 'landlord' then btrim(p_changes ->> 'landlord') else l.landlord end,
    expires         = case when p_changes ? 'expires' then btrim(p_changes ->> 'expires') else l.expires end,
    options         = case when p_changes ? 'options' then btrim(p_changes ->> 'options') else l.options end,
    notice_deadline = case when p_changes ? 'notice_deadline' then btrim(p_changes ->> 'notice_deadline') else l.notice_deadline end,
    status          = case when p_changes ? 'status' then btrim(p_changes ->> 'status') else l.status end,
    required_action = case when p_changes ? 'required_action' then btrim(p_changes ->> 'required_action') else l.required_action end,
    owner           = case when p_changes ? 'owner' then btrim(p_changes ->> 'owner') else l.owner end,
    center          = case when p_changes ? 'center' then btrim(p_changes ->> 'center') else l.center end,
    landlord_full   = case when p_changes ? 'landlord_full' then btrim(p_changes ->> 'landlord_full') else l.landlord_full end,
    share           = case when p_changes ? 'share' then btrim(p_changes ->> 'share') else l.share end,
    term_note       = case when p_changes ? 'term_note' then btrim(p_changes ->> 'term_note') else l.term_note end,
    options_note    = case when p_changes ? 'options_note' then btrim(p_changes ->> 'options_note') else l.options_note end,
    hvac_lease      = case when nested ? 'hvac_lease' then salon._json_merge(l.hvac_lease, nested -> 'hvac_lease') else l.hvac_lease end,
    cam             = case when nested ? 'cam' then salon._json_merge(l.cam, nested -> 'cam') else l.cam end,
    directory       = case when nested ? 'directory' then salon._json_merge(l.directory, nested -> 'directory') else l.directory end,
    service         = case when nested ? 'service' then salon._json_merge(l.service, nested -> 'service') else l.service end,
    quick           = case when nested ? 'quick' then salon._json_merge(l.quick, nested -> 'quick') else l.quick end,
    version = l.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where l.salon_code = p_code and l.version = p_expected_version
  returning l.salon_code, l.version, l.updated_at into res;

  if not found then
    if exists (select 1 from salon.leases where salon_code = p_code) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That lease no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('code', res.salon_code, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_lease(text, integer, jsonb) from public, anon;
grant execute on function public.salon_update_lease(text, integer, jsonb) to authenticated;

-- 2. Lease documents (file names) ----------------------------------------------------------------------------
create function salon._doc_referenced(p_salon text, p_file text)
returns text
language sql
stable
set search_path = ''
as $$
  select k.discrepancy_id from salon.discrepancy_links k where k.kind = 'documents' and k.salon_code = p_salon and k.file_name = p_file limit 1;
$$;
revoke all on function salon._doc_referenced(text, text) from public, anon, authenticated;

create function public.salon_update_lease_document(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  cur record;
  ref text;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_changes) loop
    if k <> 'file_name' then
      raise exception 'Field % cannot be edited', k using errcode = '22023';
    end if;
    perform salon._check_text('file_name', v, 200, true);
  end loop;
  select salon_code, file_name into cur from salon.lease_documents where id = p_id;
  if cur.salon_code is not null then
    perform pg_advisory_xact_lock(hashtext('salon_rows:lease_documents:' || cur.salon_code));
    if exists (select 1 from salon.lease_documents d where d.salon_code = cur.salon_code and d.id <> p_id and lower(btrim(d.file_name)) = lower(btrim(p_changes ->> 'file_name'))) then
      raise exception 'file_name % is already listed for this lease', btrim(p_changes ->> 'file_name') using errcode = '22023';
    end if;
    ref := salon._doc_referenced(cur.salon_code, cur.file_name);
    if ref is not null and btrim(p_changes ->> 'file_name') <> cur.file_name then
      raise exception 'File % is named in item % in the register. Deal with that item first, then rename the file.', cur.file_name, ref using errcode = '22023';
    end if;
  end if;
  update salon.lease_documents d set
    file_name = btrim(p_changes ->> 'file_name'), version = d.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where d.id = p_id and d.version = p_expected_version
  returning d.id, d.version, d.updated_at into res;
  if not found then
    if exists (select 1 from salon.lease_documents where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That document no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_lease_document(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_lease_document(uuid, integer, jsonb) to authenticated;

create function public.salon_add_lease_document(p_code text, p_values jsonb)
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
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'file_name') then
    raise exception 'file_name cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> 'file_name' then
      raise exception 'Field % cannot be set on a new document', k using errcode = '22023';
    end if;
    perform salon._check_text('file_name', v, 200, true);
  end loop;
  if not exists (select 1 from salon.leases where salon_code = p_code) then
    raise exception 'That lease no longer exists' using errcode = 'SL404';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:lease_documents:' || p_code));
  if exists (select 1 from salon.lease_documents d where d.salon_code = p_code and lower(btrim(d.file_name)) = lower(btrim(p_values ->> 'file_name'))) then
    raise exception 'file_name % is already listed for this lease', btrim(p_values ->> 'file_name') using errcode = '22023';
  end if;
  insert into salon.lease_documents (salon_code, sort, file_name, origin, updated_by, updated_at)
  values (p_code, salon._next_sort('lease_documents', p_code), btrim(p_values ->> 'file_name'), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_lease_document(text, jsonb) from public, anon;
grant execute on function public.salon_add_lease_document(text, jsonb) to authenticated;

create function public.salon_remove_lease_document(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur record;
  ref text;
  gone uuid;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  select salon_code, file_name into cur from salon.lease_documents where id = p_id;
  if cur.salon_code is not null then
    ref := salon._doc_referenced(cur.salon_code, cur.file_name);
    if ref is not null then
      raise exception 'File % is named in item % in the register. Deal with that item first, then remove the file.', cur.file_name, ref using errcode = '22023';
    end if;
  end if;
  delete from salon.lease_documents where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.lease_documents where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That document no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_lease_document(uuid, integer) from public, anon;
grant execute on function public.salon_remove_lease_document(uuid, integer) to authenticated;

-- 3. Actions ----------------------------------------------------------------------------------------------------
create function salon._next_sort_global(p_table text)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  live integer;
  gone integer;
begin
  execute format('select coalesce(max(sort), 0) from salon.%I', p_table) into live;
  select coalesce(max((a.before ->> 'sort')::integer), 0) into gone from app.audit_log a where a.table_name = p_table and a.action = 'delete';
  return greatest(live, gone) + 1;
end;
$$;
revoke all on function salon._next_sort_global(text) from public, anon, authenticated;

create function salon._check_action_value(k text, v jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if k = 'action' then
    perform salon._check_text_ml(k, v, 300, true);
  elsif k = 'location' or k = 'owner' then
    perform salon._check_text(k, v, 80, false);
  elsif k = 'why' then
    perform salon._check_text_ml(k, v, 600, false);
  elsif k = 'status' then
    perform salon._check_text(k, v, 40, false);
  elsif k = 'due' then
    perform salon._check_date(k, v);
  elsif k = 'codes' then
    perform salon._check_list(k, v, 20, 12);
    if exists (select 1 from jsonb_array_elements_text(v) c where not exists (select 1 from salon.salons s where s.code = btrim(c))) then
      raise exception 'codes must be salon codes that exist, like KS-LAW' using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_action_value(text, jsonb) from public, anon, authenticated;

create function public.salon_update_lease_action(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['action', 'location', 'codes', 'why', 'owner', 'due', 'status'];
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
    perform salon._check_action_value(k, v);
  end loop;
  update salon.lease_actions a set
    action = case when p_changes ? 'action' then btrim(p_changes ->> 'action') else a.action end,
    location = case when p_changes ? 'location' then btrim(p_changes ->> 'location') else a.location end,
    codes = case when p_changes ? 'codes' then salon._clean_list(p_changes -> 'codes')::json else a.codes end,
    why = case when p_changes ? 'why' then btrim(p_changes ->> 'why') else a.why end,
    owner = case when p_changes ? 'owner' then btrim(p_changes ->> 'owner') else a.owner end,
    due = case when p_changes ? 'due' then btrim(p_changes ->> 'due') else a.due end,
    status = case when p_changes ? 'status' then btrim(p_changes ->> 'status') else a.status end,
    version = a.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where a.id = p_id and a.version = p_expected_version
  returning a.id, a.version, a.updated_at into res;
  if not found then
    if exists (select 1 from salon.lease_actions where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That action no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_lease_action(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_lease_action(uuid, integer, jsonb) to authenticated;

create function public.salon_add_lease_action(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['action', 'location', 'codes', 'why', 'owner', 'due', 'status'];
  k text;
  v jsonb;
  nxt_n integer;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or not (p_values ? 'action') then
    raise exception 'action cannot be blank' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new action', k using errcode = '22023';
    end if;
    perform salon._check_action_value(k, v);
  end loop;
  perform pg_advisory_xact_lock(hashtext('salon_rows:lease_actions:*'));
  -- Action numbers are never reused, even after a removal.
  select greatest(coalesce((select max(n) from salon.lease_actions), 0),
                  coalesce((select max((a.before ->> 'n')::integer) from app.audit_log a where a.table_name = 'lease_actions' and a.action = 'delete'), 0)) + 1 into nxt_n;
  insert into salon.lease_actions (n, sort, action, location, codes, why, owner, due, status, origin, updated_by, updated_at)
  values (nxt_n, salon._next_sort_global('lease_actions'), btrim(p_values ->> 'action'), btrim(coalesce(p_values ->> 'location', '')),
          case when p_values ? 'codes' then salon._clean_list(p_values -> 'codes')::json else '[]'::json end, btrim(coalesce(p_values ->> 'why', '')),
          btrim(coalesce(p_values ->> 'owner', '')), btrim(coalesce(p_values ->> 'due', '')), coalesce(nullif(btrim(p_values ->> 'status'), ''), 'Open'),
          'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_lease_action(jsonb) from public, anon;
grant execute on function public.salon_add_lease_action(jsonb) to authenticated;

create function public.salon_remove_lease_action(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur record;
  ref text;
  gone uuid;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  select n into cur from salon.lease_actions where id = p_id;
  if cur.n is not null then
    select k.discrepancy_id into ref from salon.discrepancy_links k where k.kind = 'actions' and k.action_n = cur.n limit 1;
    if ref is not null then
      raise exception 'Action % is named in item % in the register. Deal with that item first, then remove the action.', cur.n, ref using errcode = '22023';
    end if;
  end if;
  delete from salon.lease_actions where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.lease_actions where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That action no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_lease_action(uuid, integer) from public, anon;
grant execute on function public.salon_remove_lease_action(uuid, integer) to authenticated;

-- 4. Billbacks -----------------------------------------------------------------------------------------------------
create function salon._check_billback_value(k text, v jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if k = 'code' then
    perform salon._check_text(k, v, 12, true);
    if not exists (select 1 from salon.salons s where s.code = btrim(v #>> '{}')) then
      raise exception 'code must be a salon code that exists, like KS-LAW' using errcode = '22023';
    end if;
  elsif k in ('store', 'who') then
    perform salon._check_text(k, v, 80, k = 'store');
  elsif k = 'what' then
    perform salon._check_text_ml(k, v, 300, true);
  elsif k = 'status' then
    perform salon._check_text(k, v, 40, false);
  elsif k = 'notes' then
    perform salon._check_text_ml(k, v, 600, false);
  elsif k in ('low', 'high') then
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 10000000 then
      raise exception '% must be an amount between 0 and 10000000', k using errcode = '22023';
    end if;
    if scale((v #>> '{}')::numeric) > 2 then
      raise exception '% can have at most 2 decimals', k using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function salon._check_billback_value(text, jsonb) from public, anon, authenticated;

create function public.salon_update_billback(p_id uuid, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['code', 'store', 'what', 'low', 'high', 'who', 'status', 'notes'];
  k text;
  v jsonb;
  cur record;
  new_low numeric;
  new_high numeric;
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
    perform salon._check_billback_value(k, v);
  end loop;
  select low, high into cur from salon.billbacks where id = p_id;
  if cur.low is not null then
    new_low := case when p_changes ? 'low' then (p_changes ->> 'low')::numeric else cur.low end;
    new_high := case when p_changes ? 'high' then (p_changes ->> 'high')::numeric else cur.high end;
    if new_low > new_high then
      raise exception 'low cannot be more than high' using errcode = '22023';
    end if;
  end if;
  update salon.billbacks b set
    code = case when p_changes ? 'code' then btrim(p_changes ->> 'code') else b.code end,
    store = case when p_changes ? 'store' then btrim(p_changes ->> 'store') else b.store end,
    what = case when p_changes ? 'what' then btrim(p_changes ->> 'what') else b.what end,
    low = case when p_changes ? 'low' then (p_changes ->> 'low')::numeric else b.low end,
    high = case when p_changes ? 'high' then (p_changes ->> 'high')::numeric else b.high end,
    who = case when p_changes ? 'who' then btrim(p_changes ->> 'who') else b.who end,
    status = case when p_changes ? 'status' then btrim(p_changes ->> 'status') else b.status end,
    notes = case when p_changes ? 'notes' then btrim(p_changes ->> 'notes') else b.notes end,
    version = b.version + 1, origin = 'manual', updated_by = (select auth.uid()), updated_at = now()
  where b.id = p_id and b.version = p_expected_version
  returning b.id, b.version, b.updated_at into res;
  if not found then
    if exists (select 1 from salon.billbacks where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That billback no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_update_billback(uuid, integer, jsonb) from public, anon;
grant execute on function public.salon_update_billback(uuid, integer, jsonb) to authenticated;

create function public.salon_add_billback(p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['code', 'store', 'what', 'low', 'high', 'who', 'status', 'notes'];
  k text;
  v jsonb;
  res record;
begin
  if not (select app.has_role('salon_editor')) then
    raise exception 'Not authorized to edit Salon Details' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'code is required' using errcode = '22023';
  end if;
  for k in select unnest(array['code', 'store', 'what', 'low', 'high']) loop
    if not (p_values ? k) then
      raise exception '% is required', k using errcode = '22023';
    end if;
  end loop;
  for k, v in select * from jsonb_each(p_values) loop
    if k <> all (allowed) then
      raise exception 'Field % cannot be set on a new billback', k using errcode = '22023';
    end if;
    perform salon._check_billback_value(k, v);
  end loop;
  if (p_values ->> 'low')::numeric > (p_values ->> 'high')::numeric then
    raise exception 'low cannot be more than high' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('salon_rows:billbacks:*'));
  insert into salon.billbacks (sort, code, store, what, low, high, who, status, notes, origin, updated_by, updated_at)
  values (salon._next_sort_global('billbacks'), btrim(p_values ->> 'code'), btrim(p_values ->> 'store'), btrim(p_values ->> 'what'),
          (p_values ->> 'low')::numeric, (p_values ->> 'high')::numeric, btrim(coalesce(p_values ->> 'who', '')),
          coalesce(nullif(btrim(p_values ->> 'status'), ''), 'Open'), btrim(coalesce(p_values ->> 'notes', '')), 'manual', (select auth.uid()), now())
  returning id, version, updated_at into res;
  return jsonb_build_object('id', res.id, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;
revoke all on function public.salon_add_billback(jsonb) from public, anon;
grant execute on function public.salon_add_billback(jsonb) to authenticated;

create function public.salon_remove_billback(p_id uuid, p_expected_version integer)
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
  delete from salon.billbacks where id = p_id and version = p_expected_version returning id into gone;
  if gone is null then
    if exists (select 1 from salon.billbacks where id = p_id) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That billback no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('id', gone, 'removed', true);
end;
$$;
revoke all on function public.salon_remove_billback(uuid, integer) from public, anon;
grant execute on function public.salon_remove_billback(uuid, integer) to authenticated;

-- 5. ids for the page (documents per salon, actions and billbacks in page order) ----------------------------------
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
  ) as k (key, value, ord);
$$;

-- 6. History / restore / revert / restore-record / removed list know the lease tables ----------------------------
create or replace function salon._row_key_sql(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table when 'salons' then 'code' when 'leases' then 'salon_code' else 'id::text' end;
$$;

create or replace function salon._editable_view(p_table text, p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_row is null then null else coalesce((
    select jsonb_object_agg(e.key, case when e.value = 'null'::jsonb then (case when e.key in ('inactive', 'stand_up') then 'false'::jsonb else '""'::jsonb end) else e.value end)
    from (
      select r.key, r.value from jsonb_each(p_row) r
      where (p_table = 'hvac_units' and r.key = any (array['tag', 'pos', 'make', 'model', 'tons', 'style', 'sn', 'type', 'duct', 'fuel',
                                                         'location_note', 'mfg', 'installed', 'retired', 'retired_date']))
         or (p_table = 'salons' and r.key = any (array['brand_code', 'phone', 'address', 'sqft', 'as_of', 'sheet', 'removed_note']))
         or (p_table = 'room_equipment' and r.key = any (array['model', 'sn', 'time', 'variant', 'notes', 'installed', 'mfg', 'article', 'asset']))
         or (p_table = 'fixtures' and r.key = any (array['fixture_key', 'what', 'x', 'y', 'inside']))
         or (p_table = 'doors' and r.key = any (array['label', 'x', 'y', 'w', 'h']))
         or (p_table = 'legend_items' and r.key = any (array['item']))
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'salons', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'leases', 'lease_documents', 'lease_actions', 'billbacks']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks']) then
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
  if p_table is null or p_table <> all (array['hvac_units', 'room_equipment', 'fixtures', 'doors', 'legend_items', 'rooms', 'lease_documents', 'lease_actions', 'billbacks']) then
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
  ), '[]'::jsonb);
end;
$$;
