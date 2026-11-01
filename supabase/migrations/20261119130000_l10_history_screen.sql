-- DRAFT, NOT APPLIED. Version history screen for a meeting: list every saved version and read one old document.
--
-- l10.meeting_state_history keeps each REPLACED version and l10.meeting_state holds the current one, so a meeting's full
-- history is "history rows + the current row". These wrappers are SECURITY DEFINER only so they can show the saver's display
-- name from app.profiles (which a meeting member may not read directly). Every one of them checks the same meeting role as
-- l10_load_meeting (app.has_role(l10.role_for(key))) and returns NOTHING (no rows / null) when the caller lacks it, so a
-- stc-dm member learns nothing about the leadership history, not even that versions exist.
--
-- The append-only protections on l10.meeting_state_history (no update, delete or truncate) are not touched.
-- Restoring an old version is NOT a database operation: the app reads the old document and saves it as a NEW version
-- through the normal version-checked l10_save_meeting, so history is only ever added to.

-- One row per version, newest first, WITHOUT the documents.
--  is_import: the first version of a meeting that carries an import marker and was written without a signed-in person
--             (the Lovable import: document key "_source", or "source" = 'lovable-starter-data' for the starter data).
--  source:    the marker's value, so the screen can say "Imported from Lovable" / "Starter data from Lovable".
create function public.l10_history_list(p_meeting_key text, p_limit integer default 30, p_before_version integer default null)
returns table (version integer, saved_at timestamptz, saved_by_name text, is_current boolean, is_import boolean, source text, bytes integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from l10.meetings m where m.key = p_meeting_key) then
    return;
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    return;
  end if;
  return query
  with all_versions as (
    select h.version, h.saved_at, h.saved_by, h.data, false as is_current
      from l10.meeting_state_history h where h.meeting_key = p_meeting_key
    union all
    select s.version, s.updated_at, s.updated_by, s.data, true
      from l10.meeting_state s where s.meeting_key = p_meeting_key
  ), marked as (
    select a.*,
           coalesce(a.data -> '_source' ->> 'from', a.data ->> 'source') as src,
           lag(jsonb_exists(a.data, '_source')) over (order by a.version) as prev_marked
      from all_versions a
  )
  select m.version, m.saved_at, p.display_name, m.is_current,
         (m.saved_by is null and m.src is not null and m.prev_marked is distinct from true),
         m.src, octet_length(m.data::text)
    from marked m
    left join app.profiles p on p.user_id = m.saved_by
   where p_before_version is null or m.version < p_before_version
   order by m.version desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;

-- One version's document (the current one included), or null when there is no such version or no access.
create function public.l10_history_get(p_meeting_key text, p_version integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  doc jsonb;
begin
  if not app.has_role(l10.role_for(p_meeting_key)) then
    return null;
  end if;
  select s.data into doc from l10.meeting_state s where s.meeting_key = p_meeting_key and s.version = p_version;
  if doc is null then
    select h.data into doc from l10.meeting_state_history h where h.meeting_key = p_meeting_key and h.version = p_version;
  end if;
  return doc;
end;
$$;

-- A short run of consecutive versions WITH their documents (at most 31), so one page of the screen can describe what
-- changed between neighbouring versions with one call instead of one per version.
create function public.l10_history_range(p_meeting_key text, p_from_version integer, p_to_version integer)
returns table (version integer, data jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.has_role(l10.role_for(p_meeting_key)) then
    return;
  end if;
  if p_to_version - p_from_version > 30 then
    raise exception 'ask for at most 31 versions at a time' using errcode = '22023';
  end if;
  return query
  select h.version, h.data from l10.meeting_state_history h
   where h.meeting_key = p_meeting_key and h.version between p_from_version and p_to_version
  union all
  select s.version, s.data from l10.meeting_state s
   where s.meeting_key = p_meeting_key and s.version between p_from_version and p_to_version
  order by 1;
end;
$$;

revoke all on function public.l10_history_list(text, integer, integer), public.l10_history_get(text, integer),
  public.l10_history_range(text, integer, integer) from public, anon;
grant execute on function public.l10_history_list(text, integer, integer), public.l10_history_get(text, integer),
  public.l10_history_range(text, integer, integer) to authenticated;
