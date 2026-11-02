-- DRAFT, not applied to any project. Ending a meeting and listing recaps.
--
-- l10_end_meeting saves one recap for one meeting session, as the signed-in person:
--   42501 no access to this meeting (the person must hold meeting_<key> or hub_admin)
--   22023 unknown meeting, empty or over-long session id, rating outside 1-10, a list that is
--         not a JSON array, a duration that is not 0-86400 seconds, or a payload over 256 KB
-- It is idempotent by (meeting, session): a second call for the same session changes nothing
-- and says created = false, so two attendees pressing End together save one recap.
-- Recaps are never edited or deleted by this function. l10_list_recaps reads them back through
-- the existing row-level policy, so people only see the recaps of meetings they may open.

create function public.l10_end_meeting(
  p_meeting_key      text,
  p_session_id       text,
  p_cascade          text,
  p_rating_avg       numeric,
  p_duration_seconds integer,
  p_attendees        jsonb,
  p_open_todos       jsonb,
  p_resolved_issues  jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  if p_session_id is null or length(p_session_id) not between 1 and 64 then
    raise exception 'the session id must be 1 to 64 characters' using errcode = '22023';
  end if;
  if p_rating_avg is not null and (p_rating_avg < 1 or p_rating_avg > 10) then
    raise exception 'the rating must be between 1 and 10' using errcode = '22023';
  end if;
  if p_duration_seconds is null or p_duration_seconds < 0 or p_duration_seconds > 86400 then
    raise exception 'the duration must be 0 to 86400 seconds' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_attendees, 'null'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_open_todos, 'null'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_resolved_issues, 'null'::jsonb)) <> 'array' then
    raise exception 'attendees, to-dos and issues must be JSON arrays' using errcode = '22023';
  end if;
  if octet_length(p_attendees::text) + octet_length(p_open_todos::text) + octet_length(p_resolved_issues::text) + coalesce(length(p_cascade), 0) > 262144 then
    raise exception 'the recap is over 256 KB' using errcode = '22023';
  end if;

  insert into l10.meeting_recaps
    (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, created_by)
  values
    (p_meeting_key, p_session_id, p_cascade, p_rating_avg, jsonb_array_length(p_attendees), p_duration_seconds,
     p_attendees, p_open_todos, p_resolved_issues, (select auth.uid()))
  on conflict (meeting_key, session_id) do nothing
  returning id into new_id;

  if new_id is not null then
    return jsonb_build_object('created', true, 'id', new_id);
  end if;
  return jsonb_build_object('created', false,
    'id', (select id from l10.meeting_recaps where meeting_key = p_meeting_key and session_id = p_session_id));
end;
$$;

-- Newest first. One meeting, or every meeting the person may open when the key is null.
create function public.l10_list_recaps(p_meeting_key text default null, p_limit integer default 50)
returns setof l10.meeting_recaps
language sql stable security invoker set search_path = ''
as $$
  select * from l10.meeting_recaps
  where p_meeting_key is null or meeting_key = p_meeting_key
  order by held_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

revoke all on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb),
  public.l10_list_recaps(text, integer) from public, anon;
grant execute on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb),
  public.l10_list_recaps(text, integer) to authenticated;
