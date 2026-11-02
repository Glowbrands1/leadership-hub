-- DRAFT, not applied to any project. Hooks the recorder into the existing save and end-meeting paths.
--
-- l10_save_meeting and l10_end_meeting are redefined with the SAME signatures, behaviour, error codes
-- (22023, 42501, L1001) and limits (1 MB) as 20261115120000 and 20261117120000. The only addition: after the
-- version check and the write, in the same transaction, they call the recorder, which cannot fail the call
-- (its own errors are swallowed). A stale or refused save raises before reaching it, so it records nothing.

create or replace function public.l10_save_meeting(p_meeting_key text, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_row l10.meeting_state;
  new_version integer;
  old_data jsonb;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role(l10.role_for(p_meeting_key)) then
    raise exception 'no access to this meeting' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'the meeting document must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 1048576 then
    raise exception 'the meeting document is over 1 MB' using errcode = '22023';
  end if;

  select * into current_row from l10.meeting_state where meeting_key = p_meeting_key for update;

  if not found then
    if p_expected_version <> 0 then
      raise exception 'stale: nothing is saved yet' using errcode = 'L1001';
    end if;
    new_version := 1;
    old_data := '{}'::jsonb;
    insert into l10.meeting_state (meeting_key, data, version, updated_by)
    values (p_meeting_key, p_data, 1, (select auth.uid()));
  else
    if current_row.version <> p_expected_version then
      raise exception 'stale: saved version is %, yours is %', current_row.version, p_expected_version
        using errcode = 'L1001';
    end if;
    old_data := current_row.data;
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (current_row.meeting_key, current_row.version, current_row.data, current_row.updated_at, current_row.updated_by);
    new_version := current_row.version + 1;
    update l10.meeting_state
       set data = p_data, version = new_version, updated_at = now(), updated_by = (select auth.uid())
     where meeting_key = p_meeting_key;
  end if;

  -- Notifications: compare old and new in this same transaction. Never raises.
  perform l10.record_changes(p_meeting_key, old_data, p_data, (select auth.uid()));

  return jsonb_build_object('version', new_version, 'updated_at', now());
end;
$$;

create or replace function public.l10_end_meeting(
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
    -- Recap note for the meeting's members (once: a repeated call for the same session is not "created").
    perform l10.record_recap(p_meeting_key, new_id, p_rating_avg, jsonb_array_length(p_attendees), (select auth.uid()));
    return jsonb_build_object('created', true, 'id', new_id);
  end if;
  return jsonb_build_object('created', false,
    'id', (select id from l10.meeting_recaps where meeting_key = p_meeting_key and session_id = p_session_id));
end;
$$;

revoke all on function public.l10_save_meeting(text, integer, jsonb),
  public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.l10_save_meeting(text, integer, jsonb),
  public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb) to authenticated;
