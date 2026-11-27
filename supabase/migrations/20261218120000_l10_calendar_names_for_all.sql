-- Every meeting on the calendar by name and day for everyone who sees that calendar; details for attendees only
-- (docs/calendar-design.md §5g).
--
-- The owner, 27 Nov 2026, choosing "B" for how someone who does not attend a meeting sees it: they see each meeting
-- their app's calendar covers, but only its name and day (and time, if set) on the calendar; opening it says only "You
-- are not an attendee of this meeting" (no attendees, no leader, no edit controls, no link into its content). Admins
-- keep opening every meeting ("should admins be able to open every meeting? - yes for all 3 apps").
--
-- l10._calendar_as now returns every meeting with a day in scope (the Hub: all; an Ask app: its calendar list,
-- l10._partner_calendar_keys) for every date in range, each marked attending:
--   attending true  (the meeting's role, or hub_admin): as before (key, name, team, cadence, date, start_time, minutes,
--                   tz, one_off).
--   attending false (anyone else, including an Ask app user with no Hub account): only key, name, date, start_time,
--                   minutes, tz, one_off. No team or cadence; the meeting's people are never in this reader at all.
-- The details reader (l10._schedules_as: attendees, leader, the panel) and every content reader are unchanged: still
-- attendees and admins only. An unknown partner still gets nothing (its calendar list is empty).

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
        and (p_keys is null or m.key = any (p_keys))) x), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;
