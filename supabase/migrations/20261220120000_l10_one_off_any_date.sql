-- "Only this date" on any date, including for a meeting with no weekly day (docs/calendar-design.md §5k).
--
-- The owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set time when they click on
-- that, either for a specific day or for all recurring". Until now l10._set_occurrence_as refused any date that is not
-- the meeting's weekday ("the meeting does not fall on that date"), so a meeting with no day could not be given one date,
-- and a weekly meeting could not be moved to another day for one week.
--
--   A date on the meeting's weekly pattern: as before (that date's time and length, or cancelled; cleared back to the
--     weekly schedule).
--   Any other date (always, for a meeting with no weekly day): an EXTRA date, plotted on the calendar on that date with
--     its own time and length (or the meeting's, if not given). Clearing or cancelling it removes it. Moving a weekly
--     meeting for one week is: cancel its usual date, add the other date.
-- Who may, and who is told, is unchanged: attendees and admins; the other attendees get a schedule_changed notice.

create or replace function l10._set_occurrence_as(p_user uuid, p_meeting_key text, p_date date, p_time time, p_minutes smallint, p_cancelled boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m l10.meetings%rowtype; old l10.meeting_occurrences%rowtype; had boolean; clear boolean; regular boolean;
        before_words text; after_words text;
begin
  if p_user is null or p_meeting_key is null or not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'only this meeting''s attendees and admins can change its time' using errcode = '42501';
  end if;
  select * into m from l10.meetings where key = p_meeting_key;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if p_date is null then
    raise exception 'a date is needed' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  regular := m.schedule_weekday is not null and extract(dow from p_date) = m.schedule_weekday;
  -- An extra date that is cancelled is simply not held: remove it.
  clear := (coalesce(p_cancelled, false) = false and p_time is null and p_minutes is null) or (not regular and coalesce(p_cancelled, false));
  select * into old from l10.meeting_occurrences where meeting_key = p_meeting_key and on_date = p_date for update;
  had := found;
  before_words := case
    when had then l10._time_words(coalesce(old.start_time, m.schedule_time), coalesce(old.minutes, m.schedule_minutes), old.cancelled)
    when regular then l10._time_words(m.schedule_time, m.schedule_minutes, false)
    else 'not held' end;
  if clear then
    delete from l10.meeting_occurrences where meeting_key = p_meeting_key and on_date = p_date;
    after_words := case when regular then l10._time_words(m.schedule_time, m.schedule_minutes, false) else 'not held' end;
  else
    insert into l10.meeting_occurrences (meeting_key, on_date, start_time, minutes, cancelled, updated_by, updated_at)
    values (p_meeting_key, p_date, p_time, p_minutes, coalesce(p_cancelled, false), p_user, now())
    on conflict (meeting_key, on_date) do update
      set start_time = excluded.start_time, minutes = excluded.minutes, cancelled = excluded.cancelled,
          updated_by = excluded.updated_by, updated_at = now();
    after_words := l10._time_words(coalesce(p_time, m.schedule_time), coalesce(p_minutes, m.schedule_minutes), coalesce(p_cancelled, false));
  end if;
  if before_words is distinct from after_words then
    perform l10._notify_schedule_change(p_meeting_key, 'schedule:' || to_char(p_date, 'YYYY-MM-DD'),
      to_char(p_date, 'Dy, Mon FMDD') || ' only: from ' || before_words || ' to ' || after_words, p_user);
  end if;
  return jsonb_build_object('key', p_meeting_key, 'date', to_char(p_date, 'YYYY-MM-DD'), 'cleared', clear);
end;
$$;
revoke all on function l10._set_occurrence_as(uuid, text, date, time, smallint, boolean) from public, anon, authenticated, service_role;

-- The calendar: the weekly dates as before, plus every extra date (one_off true), with the same attending rule
-- (20261218120000).
create or replace function l10._calendar_as(p_user uuid, p_keys text[], p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'the range must be 0 to 62 days' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(
             case when x.attending then jsonb_build_object(
               'key', x.key, 'name', x.name, 'team', x.team, 'cadence', x.cadence, 'date', x.d, 'start_time', x.t,
               'minutes', x.minutes, 'tz', x.tz, 'one_off', x.one_off, 'attending', true)
             else jsonb_build_object(
               'key', x.key, 'name', x.name, 'date', x.d, 'start_time', x.t,
               'minutes', x.minutes, 'tz', x.tz, 'one_off', x.one_off, 'attending', false)
             end
           order by x.d, x.t nulls last, x.key)
    from (
      select m.key, m.name, m.team, m.cadence, m.schedule_tz as tz,
             to_char(g.d, 'YYYY-MM-DD') as d,
             to_char(coalesce(o.start_time, m.schedule_time), 'HH24:MI') as t,
             coalesce(o.minutes, m.schedule_minutes) as minutes,
             o.meeting_key is not null as one_off,
             (p_user is not null and app.has_role_for(p_user, l10.role_for(m.key))) as attending
      from l10.meetings m
      cross join generate_series(p_from, p_to, interval '1 day') as g(d)
      left join l10.meeting_occurrences o on o.meeting_key = m.key and o.on_date = g.d::date
      where m.schedule_weekday is not null
        and extract(dow from g.d) = m.schedule_weekday
        and not coalesce(o.cancelled, false)
        and (p_keys is null or m.key = any (p_keys))
      union all
      select m.key, m.name, m.team, m.cadence, m.schedule_tz,
             to_char(o.on_date, 'YYYY-MM-DD'),
             to_char(coalesce(o.start_time, m.schedule_time), 'HH24:MI'),
             coalesce(o.minutes, m.schedule_minutes),
             true,
             (p_user is not null and app.has_role_for(p_user, l10.role_for(m.key)))
      from l10.meeting_occurrences o
      join l10.meetings m on m.key = o.meeting_key
      where o.on_date between p_from and p_to
        and not o.cancelled
        and (m.schedule_weekday is null or extract(dow from o.on_date) <> m.schedule_weekday)
        and (p_keys is null or m.key = any (p_keys))) x), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;
