-- Phase 2c-1: edit a salon's header facts and TV sizes. Forward-only.
-- public.salon_update_salon copies public.salon_update_hvac_unit's pattern exactly:
-- security definer (no write grants exist), salon_editor check, expected version,
-- per-field validation with 22023 messages, SL409 on a stale version, SL404 on an
-- unknown salon, audited by the table trigger, origin 'manual', and a reply that
-- holds only { code, version, updated_at }.
--
-- Fields (p_changes keys): brand_code, phone, address, sqft, as_of, sheet, tv_counter,
-- tv_lobby, tv_note, removed_note. The three tv_* keys change the keys of the stored
-- tv object { counter, lobby, note } and always write all three keys back, in that
-- order, so the object keeps its shape. sqft '' is stored as null ("not on sheet").
-- Name, state and code are not editable here.

create function public.salon_update_salon(p_code text, p_expected_version integer, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed text[] := array['brand_code', 'phone', 'address', 'sqft', 'as_of', 'sheet', 'tv_counter', 'tv_lobby', 'tv_note', 'removed_note'];
  limits  jsonb  := '{"brand_code":40,"phone":40,"address":200,"sqft":12,"as_of":40,"sheet":60,"tv_counter":12,"tv_lobby":12,"tv_note":200,"removed_note":1000}';
  k   text;
  v   jsonb;
  t   text;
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
    if k in ('brand_code', 'sheet') and t = '' then
      raise exception '% cannot be blank', k using errcode = '22023';
    elsif k = 'phone' and t <> '' and length(regexp_replace(t, '[^0-9]', '', 'g')) < 7 then
      raise exception 'phone must have at least 7 digits, or be blank' using errcode = '22023';
    elsif k = 'sqft' and t <> '' and t !~ '^([1-9][0-9]{0,2}(,[0-9]{3})+|[1-9][0-9]*)$' then
      raise exception 'sqft must be a whole number like 2,800, or blank' using errcode = '22023';
    elsif k in ('tv_counter', 'tv_lobby') and t <> '' and t !~ '^[0-9]{1,3}(\.[0-9])?"$' then
      raise exception '% must be a size like 55" or blank', k using errcode = '22023';
    end if;
  end loop;

  update salon.salons s set
    brand_code   = case when p_changes ? 'brand_code' then btrim(p_changes ->> 'brand_code') else s.brand_code end,
    phone        = case when p_changes ? 'phone' then btrim(p_changes ->> 'phone') else s.phone end,
    address      = case when p_changes ? 'address' then btrim(p_changes ->> 'address') else s.address end,
    sqft         = case when p_changes ? 'sqft' then nullif(btrim(p_changes ->> 'sqft'), '') else s.sqft end,
    as_of        = case when p_changes ? 'as_of' then btrim(p_changes ->> 'as_of') else s.as_of end,
    sheet        = case when p_changes ? 'sheet' then btrim(p_changes ->> 'sheet') else s.sheet end,
    removed_note = case when p_changes ? 'removed_note' then btrim(p_changes ->> 'removed_note') else s.removed_note end,
    tv = case when p_changes ? 'tv_counter' or p_changes ? 'tv_lobby' or p_changes ? 'tv_note' then
           json_build_object(
             'counter', case when p_changes ? 'tv_counter' then btrim(p_changes ->> 'tv_counter') else coalesce(s.tv ->> 'counter', '') end,
             'lobby',   case when p_changes ? 'tv_lobby' then btrim(p_changes ->> 'tv_lobby') else coalesce(s.tv ->> 'lobby', '') end,
             'note',    case when p_changes ? 'tv_note' then btrim(p_changes ->> 'tv_note') else coalesce(s.tv ->> 'note', '') end)
         else s.tv end,
    version      = s.version + 1,
    origin       = 'manual',
    updated_by   = (select auth.uid()),
    updated_at   = now()
  where s.code = p_code and s.version = p_expected_version
  returning s.code, s.version, s.updated_at into res;

  if not found then
    if exists (select 1 from salon.salons where code = p_code) then
      raise exception 'Someone else changed this. Review and retry.' using errcode = 'SL409';
    end if;
    raise exception 'That salon no longer exists' using errcode = 'SL404';
  end if;
  return jsonb_build_object('code', res.code, 'version', res.version, 'updated_at', res.updated_at);
end;
$$;

revoke all on function public.salon_update_salon(text, integer, jsonb) from public, anon;
grant execute on function public.salon_update_salon(text, integer, jsonb) to authenticated;
