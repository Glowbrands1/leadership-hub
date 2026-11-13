-- DRAFT, not applied to any project. The STC DM L10 has no Reference views (its leader's request, 13 Nov 2026).
--
-- The Business Plan (`vto`) and the Accountability Chart (`seats`) of a meeting live INSIDE that meeting's own document
-- (l10.meeting_state.data, and every saved version in l10.meeting_state_history). Hiding the links is not enough:
-- anyone with meeting_stc_dm could still read them through the load / history functions (the Hub's page, the partner
-- API for Ask Sunny, the assistant's getMeeting tool) or by selecting the table directly. So, for the STC DM L10 only:
--
--   1. Every read leaves `vto` and `seats` out: l10_load_meeting, l10_history_get, l10_history_range and their
--      internal bodies (which the partner functions use too).
--   2. Every save keeps the stored `vto` and `seats` as they are, whatever the document sent: nothing is deleted, and
--      nobody can write them from the STC DM page either. A version restored from history keeps them too.
--   3. Signed-in users can no longer select the `data` column of l10.meeting_state / l10.meeting_state_history
--      directly (they read documents only through the functions, which apply 1). The other columns stay readable,
--      under the same row policies, so l10_meeting_history and every other reader keep working.
--      This applies to every meeting: no Hub code selects those tables directly (only the functions do).
--
-- Nothing is deleted: the STC DM document's stored `vto` / `seats`, and every saved version, are untouched. The
-- Leadership L10 (and every other meeting) is unchanged. Leadership members and hub admins keep the company Business
-- Plan and org chart through the Leadership L10.

create function l10.reference_hidden(p_meeting_key text)
returns boolean
language sql immutable set search_path = ''
as $$ select p_meeting_key = 'stc-dm' $$;

-- What a reader may see of one meeting's document.
create function l10.visible_doc(p_meeting_key text, p_data jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case
    when p_data is not null and jsonb_typeof(p_data) = 'object' and l10.reference_hidden(p_meeting_key)
      then p_data - 'vto' - 'seats'
    else p_data
  end
$$;

revoke all on function l10.reference_hidden(text), l10.visible_doc(text, jsonb) from public, anon, authenticated, service_role;

/* ── 1. Reads ─────────────────────────────────────────────────────────── */

create or replace function l10._load_meeting_as(p_user uuid, p_meeting_key text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('version', s.version, 'updated_at', s.updated_at, 'data', l10.visible_doc(s.meeting_key, s.data))
  from l10.meeting_state s
  where s.meeting_key = p_meeting_key and app.has_role_for(p_user, l10.role_for(s.meeting_key))
$$;

-- The Hub's own load: was SECURITY INVOKER over the table's row policy; now the same rule (the caller holds the
-- meeting's role) through the internal body, so it can leave the Reference out and the table's data column can be
-- closed to direct reads. Same signature, same answer shape.
create or replace function public.l10_load_meeting(p_meeting_key text)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._load_meeting_as((select auth.uid()), p_meeting_key) $$;

create or replace function l10._history_get_as(p_user uuid, p_meeting_key text, p_version integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  doc jsonb;
begin
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    return null;
  end if;
  select s.data into doc from l10.meeting_state s where s.meeting_key = p_meeting_key and s.version = p_version;
  if doc is null then
    select h.data into doc from l10.meeting_state_history h where h.meeting_key = p_meeting_key and h.version = p_version;
  end if;
  return l10.visible_doc(p_meeting_key, doc);
end;
$$;

create or replace function l10._history_range_as(p_user uuid, p_meeting_key text, p_from_version integer, p_to_version integer)
returns table (version integer, data jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    return;
  end if;
  if p_to_version - p_from_version > 30 then
    raise exception 'ask for at most 31 versions at a time' using errcode = '22023';
  end if;
  return query
  select v.version, l10.visible_doc(p_meeting_key, v.data) from (
    select h.version, h.data from l10.meeting_state_history h
     where h.meeting_key = p_meeting_key and h.version between p_from_version and p_to_version
    union all
    select s.version, s.data from l10.meeting_state s
     where s.meeting_key = p_meeting_key and s.version between p_from_version and p_to_version
  ) v
  order by 1;
end;
$$;

/* ── 2. Saves keep the stored Reference ─────────────────────────────────── */

create or replace function l10._save_meeting_as(p_user uuid, p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_row l10.meeting_state;
  new_version integer;
  old_data jsonb;
  doc jsonb := p_data;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  if doc is null or jsonb_typeof(doc) <> 'object' then
    raise exception 'the meeting document must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(doc::text) > 1048576 then
    raise exception 'the meeting document is over 1 MB' using errcode = '22023';
  end if;
  -- A meeting without the Reference never takes it from a save.
  if l10.reference_hidden(p_meeting_key) then
    doc := doc - 'vto' - 'seats';
  end if;

  select * into current_row from l10.meeting_state where meeting_key = p_meeting_key for update;

  if not found then
    if p_expected_version <> 0 then
      raise exception 'stale: nothing is saved yet' using errcode = 'L1001';
    end if;
    new_version := 1;
    old_data := '{}'::jsonb;
    insert into l10.meeting_state (meeting_key, data, version, updated_by)
    values (p_meeting_key, doc, 1, p_user);
  else
    if current_row.version <> p_expected_version then
      raise exception 'stale: saved version is %, yours is %', current_row.version, p_expected_version
        using errcode = 'L1001';
    end if;
    old_data := current_row.data;
    -- ...and keeps the stored one exactly as it is (hidden, never deleted).
    if l10.reference_hidden(p_meeting_key) then
      if old_data ? 'vto' then doc := doc || jsonb_build_object('vto', old_data -> 'vto'); end if;
      if old_data ? 'seats' then doc := doc || jsonb_build_object('seats', old_data -> 'seats'); end if;
    end if;
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (current_row.meeting_key, current_row.version, current_row.data, current_row.updated_at, current_row.updated_by);
    new_version := current_row.version + 1;
    update l10.meeting_state
       set data = doc, version = new_version, updated_at = now(), updated_by = p_user
     where meeting_key = p_meeting_key;
  end if;

  -- Notifications: compare old and new in this same transaction. Never raises.
  perform l10.record_changes(p_meeting_key, old_data, doc, p_user);

  return jsonb_build_object('version', new_version, 'updated_at', now());
end;
$$;

revoke all on function l10._load_meeting_as(uuid, text), l10._history_get_as(uuid, text, integer),
  l10._history_range_as(uuid, text, integer, integer), l10._save_meeting_as(uuid, text, integer, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.l10_load_meeting(text) from public, anon;
grant execute on function public.l10_load_meeting(text) to authenticated;

/* ── 3. No direct reads of the documents ───────────────────────────────── */

revoke select on l10.meeting_state from authenticated;
grant select (meeting_key, version, updated_at, updated_by) on l10.meeting_state to authenticated;
revoke select on l10.meeting_state_history from authenticated;
grant select (id, meeting_key, version, saved_at, saved_by) on l10.meeting_state_history to authenticated;
