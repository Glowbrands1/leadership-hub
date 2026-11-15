-- Meeting notes and to-do counts on a recap (the owner's request, 15 Nov 2026).
--
-- The DM L10s' pages follow Bloom Growth's, whose meeting summary has a NOTES section, a "To-dos completed" figure and
-- the issues solved by owner. The meeting's shared notes pad lives in the meeting document (doc.meetingNotes); when a
-- meeting is ended, the page now passes those notes and how many of the meeting's to-dos were done to the recap.
--
-- 1. l10.meeting_recaps gets nullable `notes`, `todos_done` and `todos_total` columns. Existing recaps keep null
--    (the summary shows a dash); nothing else in the table changes. Readers return the whole row
--    (setof l10.meeting_recaps), so they carry them with no change.
--    resolved_issues (jsonb) is unchanged as a column. New recaps may store each solved issue as {"title", "owner"}
--    instead of a plain title; the app's readers accept both.
-- 2. l10._end_meeting_as, public.l10_end_meeting and public.l10_partner_end_meeting take three new last parameters,
--    `p_notes text default null`, `p_todos_done integer default null` and `p_todos_total integer default null`. A new parameter makes a new signature, so each is dropped and created again (an
--    overload next to the old one would make an 8-argument call ambiguous). Callers that do not pass it keep working:
--    the default is null, and the recap is saved exactly as before. The body of l10._end_meeting_as is the one in
--    20261130120000_l10_partner_access.sql with the new values added to the insert and to the replacement of an
--    auto-saved recap, the notes counted in the 256 KB size check (an empty string is stored as null), and the counts
--    checked: both given or both null, 0 <= done <= total <= 100000. The scheduled auto-save
--    (l10.auto_save_recaps) is not changed: an auto-saved recap has no notes until someone ends the meeting.
-- 3. The grants are the same as before: the internal body to no one, l10_end_meeting to authenticated,
--    l10_partner_end_meeting to service_role.

alter table l10.meeting_recaps add column notes text;
alter table l10.meeting_recaps add column todos_done integer;
alter table l10.meeting_recaps add column todos_total integer;

drop function public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb);
drop function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb);
drop function l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb);

create function l10._end_meeting_as(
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

  -- New recap, or replace an auto-saved one for this session (keeping its held_at); a recap someone
  -- saved on purpose is never changed.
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
   where l10.meeting_recaps.auto_saved
  returning id, (xmax = 0) into row_id, inserted;

  if row_id is not null and inserted then
    -- Recap note for the meeting's members (once: a repeated call for the same session is not "created").
    perform l10.record_recap(p_meeting_key, row_id, p_rating_avg, jsonb_array_length(p_attendees), p_user);
    return jsonb_build_object('created', true, 'id', row_id);
  end if;
  if row_id is not null then
    -- Replaced an auto-saved recap: members were already told about it, so no second note.
    return jsonb_build_object('created', true, 'replaced', true, 'id', row_id);
  end if;
  return jsonb_build_object('created', false,
    'id', (select id from l10.meeting_recaps where meeting_key = p_meeting_key and session_id = p_session_id));
end;
$$;

revoke all on function l10._end_meeting_as(uuid, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)
from public, anon, authenticated, service_role;

create function public.l10_end_meeting(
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
language sql security definer set search_path = ''
as $$
  select l10._end_meeting_as((select auth.uid()), p_meeting_key, p_session_id, p_cascade, p_rating_avg,
                             p_duration_seconds, p_attendees, p_open_todos, p_resolved_issues, p_notes,
                             p_todos_done, p_todos_total)
$$;

revoke all on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer) from public, anon;
grant execute on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer) to authenticated;

create function public.l10_partner_end_meeting(
  p_partner          text,
  p_email            text,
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
language sql security definer set search_path = ''
as $$
  select l10._end_meeting_as(l10._partner_user_for(p_partner, p_email, p_meeting_key), p_meeting_key, p_session_id, p_cascade,
                             p_rating_avg, p_duration_seconds, p_attendees, p_open_todos, p_resolved_issues, p_notes,
                             p_todos_done, p_todos_total)
$$;

revoke all on function public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)
from public, anon, authenticated;
grant execute on function public.l10_partner_end_meeting(text, text, text, text, text, numeric, integer, jsonb, jsonb, jsonb, text, integer, integer)
to service_role;
