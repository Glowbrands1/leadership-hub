-- Phase 2c-2b: QA fixes after the history/restore slice. Forward-only.
--  F1  HVAC text fields get length limits and control characters are refused, like
--      salon_update_salon, so one paste cannot make the page absurdly wide.
--  (a) A unit's tag is unique per salon ignoring case and surrounding spaces, on add
--      and on edit (a restore goes through the edit, so it is covered too).
--  (b) The append-only triggers on app.audit_log fire even when the owner sets
--      session_replication_role = replica.

-- F1 ---------------------------------------------------------------------------------
create or replace function salon._check_hvac_value(k text, v jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  limits jsonb := '{"tag":40,"pos":40,"make":60,"model":60,"style":40,"sn":60,"type":40,"duct":40,"fuel":40,"location_note":200,"installed":40,"retired_date":40}';
  t text;
begin
  if k = 'tons' then
    if not (jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric >= 0 or v = '""'::jsonb) then
      raise exception 'tons must be a number or blank' using errcode = '22023';
    end if;
    if jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric > 1000 then
      raise exception 'tons must be at most 1000' using errcode = '22023';
    end if;
  elsif k = 'retired' then
    if jsonb_typeof(v) <> 'boolean' then
      raise exception 'retired must be true or false' using errcode = '22023';
    end if;
  else
    if jsonb_typeof(v) <> 'string' then
      raise exception '% must be text', k using errcode = '22023';
    end if;
    t := btrim(v #>> '{}');
    if limits ? k and length(t) > (limits ->> k)::integer then
      raise exception '% is too long (at most % characters)', k, limits ->> k using errcode = '22023';
    end if;
    if t ~ '[[:cntrl:]]' then
      raise exception '% cannot contain line breaks or control characters', k using errcode = '22023';
    end if;
    if k = 'tag' and t = '' then
      raise exception 'tag cannot be blank' using errcode = '22023';
    end if;
    -- checked as sent (not trimmed): mfg is stored as sent and the page parses it
    if k = 'mfg' and (v #>> '{}') <> '' and (v #>> '{}') !~ '^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$' then
      raise exception 'mfg must look like "Mar 2019" or be blank' using errcode = '22023';
    end if;
  end if;
end;
$$;

-- (a) tag uniqueness on edit (the add function is replaced below) --------------------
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
    perform salon._check_hvac_value(k, v);
  end loop;

  if p_changes ? 'tag' then
    select salon_code into sc from salon.hvac_units where id = p_id;
    if sc is not null then
      perform pg_advisory_xact_lock(hashtext('salon_add_hvac_unit:' || sc));
      if exists (select 1 from salon.hvac_units u
                  where u.salon_code = sc and u.id <> p_id and lower(btrim(u.tag)) = lower(btrim(p_changes ->> 'tag'))) then
        raise exception 'tag % is already used at this salon', btrim(p_changes ->> 'tag') using errcode = '22023';
      end if;
    end if;
  end if;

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

create or replace function public.salon_add_hvac_unit(p_code text, p_values jsonb)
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
  if exists (select 1 from salon.hvac_units u where u.salon_code = p_code and lower(btrim(u.tag)) = lower(btrim(p_values ->> 'tag'))) then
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

-- (b) the log's guards fire in every session mode -----------------------------------------
alter table app.audit_log enable always trigger audit_log_no_update_delete;
alter table app.audit_log enable always trigger audit_log_no_truncate;
