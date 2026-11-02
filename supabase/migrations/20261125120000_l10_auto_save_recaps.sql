-- DRAFT, not applied to any project. Auto-saved recaps for meetings nobody ended.
--
-- Why: a recap is written only when someone presses "End meeting & save recap". Meetings that were
-- held but never ended (e.g. Leadership on Aug 31, Sep 14, Sep 21 and Oct 19) have no recap.
--
-- What this adds:
--   1. l10.meeting_recaps.auto_saved: true for a recap the scheduled job saved, so the recaps screen can say
--      "Auto-saved: meeting was not ended".
--   2. l10.auto_save_unended_meetings(p_now): for each meeting whose clock was started, is not ended and has a
--      session id, and that has been quiet for an hour AND is two hours past its planned length (cadence,
--      default 90 min), it saves the recap from the last saved document (the same fields the page sends:
--      cascade, attendees and ratings, average rating, open to-dos, issues solved in this session) and marks
--      the meeting over, exactly as a save does (history row, version + 1). A clock that ran less than
--      10 minutes up to the last save is "never really run": no recap, nothing changes. Not callable through
--      the Data API; it runs inside the database (see 3).
--   3. If pg_cron is enabled, the job is scheduled every 30 minutes. Enabling pg_cron is a separate decision;
--      without it this migration only adds the column and functions.
--   4. l10_end_meeting keeps its signature, errors and limits. One change: if the recap for that
--      (meeting, session) was auto-saved, the person's End replaces it (same row, auto_saved = false) and
--      returns created = true, replaced = true. So a session never has two recaps, and an auto-save never
--      replaces a recap someone saved on purpose.
--
-- The same rules in TypeScript (fixture mode and unit tests): src/lib/meetings/autosave.ts.

alter table l10.meeting_recaps add column auto_saved boolean not null default false;

create function l10.auto_save_unended_meetings(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r          record;
  t          jsonb;
  session    text;
  start_at   timestamptz;
  minutes    integer;
  accum_ms   numeric;
  run_ms     numeric;
  run_secs   integer;
  people     jsonb;
  avg_rating numeric;
  todos      jsonb;
  solved     jsonb;
  new_id     uuid;
  closed     integer := 0;
begin
  for r in
    select s.meeting_key, s.data, s.version, s.updated_at, s.updated_by, m.cadence
      from l10.meeting_state s
      join l10.meetings m on m.key = s.meeting_key
     where s.data->'timer'->'started' = 'true'::jsonb
       and coalesce(s.data->'timer'->'ended', 'false'::jsonb) <> 'true'::jsonb
       and coalesce(s.data->'timer'->>'sessionId', '') <> ''
       and s.updated_at < p_now - interval '1 hour'
     order by s.meeting_key
       for update of s skip locked
  loop
    t := r.data->'timer';
    session := t->>'sessionId';
    if length(session) > 64 then continue; end if;
    begin
      start_at := session::timestamptz;
    exception when others then
      start_at := r.updated_at;
    end;
    minutes := coalesce(substring(r.cadence from '(\d+)\s*min')::integer, 90);
    if start_at + make_interval(mins => minutes) + interval '2 hours' > p_now then continue; end if;

    -- Clock time up to the last save (a clock left running after everyone left does not count).
    accum_ms := case when jsonb_typeof(t->'accum') = 'number' then (t->>'accum')::numeric else 0 end;
    run_ms := case
      when t->'running' = 'true'::jsonb and jsonb_typeof(t->'startedAt') = 'number'
        then greatest(0, extract(epoch from r.updated_at) * 1000 - (t->>'startedAt')::numeric)
      else 0 end;
    run_secs := least(86400, floor((accum_ms + run_ms) / 1000))::integer;
    if run_secs < 600 then continue; end if;

    -- The recap, as the page builds it (buildRecap in src/lib/meetings/doc.ts).
    select coalesce(jsonb_agg(jsonb_build_object('name', a->>'name', 'rating', case when jsonb_typeof(a->'rating') = 'number' then a->'rating' end) order by n), '[]'::jsonb),
           avg((a->>'rating')::numeric) filter (where jsonb_typeof(a->'rating') = 'number')
      into people, avg_rating
      from jsonb_array_elements(case when jsonb_typeof(r.data->'attendees') = 'array' then r.data->'attendees' else '[]'::jsonb end) with ordinality as x(a, n);
    select coalesce(jsonb_agg(td order by n), '[]'::jsonb) into todos
      from jsonb_array_elements(case when jsonb_typeof(r.data->'todos') = 'array' then r.data->'todos' else '[]'::jsonb end) with ordinality as x(td, n)
     where coalesce(td->'done', 'false'::jsonb) <> 'true'::jsonb;
    select coalesce(jsonb_agg(i->>'title' order by n), '[]'::jsonb) into solved
      from jsonb_array_elements(case when jsonb_typeof(r.data->'issues') = 'array' then r.data->'issues' else '[]'::jsonb end) with ordinality as x(i, n)
     where i->'resolved' = 'true'::jsonb and i->>'resolvedSession' = session;

    new_id := null;
    insert into l10.meeting_recaps
      (meeting_key, session_id, held_at, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, created_by, auto_saved)
    values
      (r.meeting_key, session, start_at, coalesce(r.data->>'cascade', ''), avg_rating, jsonb_array_length(people), run_secs,
       people, todos, solved, null, true)
    on conflict (meeting_key, session_id) do nothing
    returning id into new_id;
    if new_id is not null then
      perform l10.record_recap(r.meeting_key, new_id, avg_rating, jsonb_array_length(people), null);
    end if;

    -- Close the meeting the way a save does: keep the replaced version, bump the version (open pages then
    -- reload instead of silently reopening it), and say it was auto-saved.
    insert into l10.meeting_state_history (meeting_key, version, data, saved_at, saved_by)
    values (r.meeting_key, r.version, r.data, r.updated_at, r.updated_by);
    update l10.meeting_state
       set data = jsonb_set(r.data, '{timer}', t || jsonb_build_object('running', false, 'startedAt', null, 'accum', run_secs * 1000, 'ended', true, 'autoSaved', true)),
           version = r.version + 1,
           updated_at = now(),
           updated_by = null
     where meeting_key = r.meeting_key;
    closed := closed + 1;
  end loop;
  return closed;
end;
$$;

revoke all on function l10.auto_save_unended_meetings(timestamptz) from public, anon, authenticated, service_role;

-- Same signature, behaviour, error codes and limits as 20261124120200; only the conflict case changes.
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
  row_id   uuid;
  inserted boolean;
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

  -- New recap, or replace an auto-saved one for this session (keeping its held_at); a recap someone
  -- saved on purpose is never changed.
  insert into l10.meeting_recaps
    (meeting_key, session_id, cascade, rating_avg, attendee_count, duration_seconds, attendees, open_todos, resolved_issues, created_by)
  values
    (p_meeting_key, p_session_id, p_cascade, p_rating_avg, jsonb_array_length(p_attendees), p_duration_seconds,
     p_attendees, p_open_todos, p_resolved_issues, (select auth.uid()))
  on conflict (meeting_key, session_id) do update
     set cascade = excluded.cascade, rating_avg = excluded.rating_avg, attendee_count = excluded.attendee_count,
         duration_seconds = excluded.duration_seconds, attendees = excluded.attendees, open_todos = excluded.open_todos,
         resolved_issues = excluded.resolved_issues, created_by = excluded.created_by, auto_saved = false
   where l10.meeting_recaps.auto_saved
  returning id, (xmax = 0) into row_id, inserted;

  if row_id is not null and inserted then
    -- Recap note for the meeting's members (once: a repeated call for the same session is not "created").
    perform l10.record_recap(p_meeting_key, row_id, p_rating_avg, jsonb_array_length(p_attendees), (select auth.uid()));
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

revoke all on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.l10_end_meeting(text, text, text, numeric, integer, jsonb, jsonb, jsonb) to authenticated;

-- Every 30 minutes, only where pg_cron is enabled (a separate decision for whoever applies this).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('l10-auto-save-recaps', '*/30 * * * *', 'select l10.auto_save_unended_meetings()');
  else
    raise notice 'pg_cron is not enabled: l10.auto_save_unended_meetings() is installed but not scheduled.';
  end if;
end $$;
