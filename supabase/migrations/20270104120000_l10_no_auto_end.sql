-- L10: meetings never end on their own, and a meeting that was ended can be resumed and ended again.
--
-- Pau, 15 Dec 2026: "no it shouldn auto end" (after a DM L10 attendee was stuck on the "Auto-saved: meeting was not
-- ended" screen, and auto-saved recaps showed lengths like 24 h 0 min and 19 h 56 min).
--
--   1. The scheduled auto-save (cron job l10-auto-save-recaps, 20261125120000) is unscheduled. A meeting stays open
--      until someone presses End. l10.auto_save_unended_meetings is kept, unscheduled, so this can be undone by
--      scheduling it again.
--   2. Auto-saved recaps longer than the meeting's planned length are cut to the planned length. Their length was
--      measured up to the meeting's last save, so a clock left running overnight counted the night (up to 24 h).
--   3. l10._end_meeting_as: a later End for the same session replaces the recap saved before (it used to replace
--      only an auto-saved one), so End -> Resume -> End keeps one recap with everything in it. No second notification;
--      a deleted recap stays deleted.
--      Same signature, checks, error codes and limits as 20261205120000; only the conflict case changes, so the
--      callers (l10_end_meeting, l10_partner_end_meeting) and their grants are unchanged.

do $$
begin
  -- cron.job is named only inside EXECUTE, so this runs where pg_cron is not installed (local tests) too.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'l10-auto-save-recaps'$q$;
  end if;
end;
$$;

update l10.meeting_recaps r
   set duration_seconds = coalesce(substring(m.cadence from '(\d+)\s*min')::integer, 90) * 60
  from l10.meetings m
 where m.key = r.meeting_key
   and r.auto_saved
   and r.duration_seconds > coalesce(substring(m.cadence from '(\d+)\s*min')::integer, 90) * 60;

create or replace function l10._end_meeting_as(
  p_user             uuid,
  p_meeting_key      text,
  p_session_id       text,
  p_cascade          text,
  p_rating_avg       numeric,
  p_duration_seconds integer,
  p_attendees        jsonb,
  p_open_todos       jsonb,
  p_resolved_issues  jsonb,
  p_notes            text default null,
  p_todos_done       integer default null,
  p_todos_total      integer default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  row_id   uuid;
  inserted boolean;
begin
  if not exists (select 1 from l10.meetings where key = p_meeting_key) then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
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
  if octet_length(p_attendees::text) + octet_length(p_open_todos::text) + octet_length(p_resolved_issues::text) + coalesce(length(p_cascade), 0) + coalesce(length(p_notes), 0) > 262144 then
    raise exception 'the recap is over 256 KB' using errcode = '22023';
  end if;
  if (p_todos_done is null) <> (p_todos_total is null)
     or (p_todos_total is not null and (p_todos_done < 0 or p_todos_done > p_todos_total or p_todos_total > 100000)) then
    raise exception 'the to-do counts must be both given, 0 <= done <= total <= 100000' using errcode = '22023';
  end if;

  -- New recap, or replace the one already saved for this session (keeping its held_at): the latest End
  -- wins, so a meeting someone ended, then resumed and ended again, keeps one recap with everything in it. A
  -- deleted recap is left deleted (20261126120000): ending its session again returns created = false.
  insert into l10.meeting_recaps
    (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, created_by, notes, todos_done, todos_total)
  values
    (p_meeting_key, p_session_id, p_cascade, p_rating_avg, jsonb_array_length(p_attendees), p_duration_seconds,
     p_attendees, p_open_todos, p_resolved_issues, p_user, nullif(p_notes, ''), p_todos_done, p_todos_total)
  on conflict (meeting_key, session_id) do update
     set cascade = excluded.cascade, rating_avg = excluded.rating_avg, attendee_count = excluded.attendee_count,
         duration_seconds = excluded.duration_seconds, attendees = excluded.attendees, open_todos = excluded.open_todos,
         resolved_issues = excluded.resolved_issues, created_by = excluded.created_by, notes = excluded.notes,
         todos_done = excluded.todos_done, todos_total = excluded.todos_total, auto_saved = false
   where l10.meeting_recaps.deleted_at is null
  returning id, (xmax = 0) into row_id, inserted;

  if row_id is not null and inserted then
    -- Recap note for the meeting's members (once: a repeated call for the same session is not "created").
    perform l10.record_recap(p_meeting_key, row_id, p_rating_avg, jsonb_array_length(p_attendees), p_user);
    return jsonb_build_object('created', true, 'id', row_id);
  end if;
  if row_id is not null then
    -- Replaced this session's recap: members were already told about it, so no second note.
    return jsonb_build_object('created', true, 'replaced', true, 'id', row_id);
  end if;
  return jsonb_build_object('created', false,
    'id', (select id from l10.meeting_recaps where meeting_key = p_meeting_key and session_id = p_session_id));
end;
$$;

revoke all on function l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)
from public, anon, authenticated, service_role;
