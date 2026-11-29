-- DRAFT, not applied to any project. Upcoming meetings for the Calendar tab (docs/calendar-design.md), in the Hub and
-- in the partner apps (Ask Sunny, Ask Bubbles) through the partner API.
--
-- 1. A structured weekly schedule on l10.meetings. Until now there was only display text (cadence, "Tuesdays · 90 min").
--    New columns: schedule_weekday (0 = Sunday), schedule_time (Central, null = time not set), schedule_minutes and
--    schedule_tz (always America/Chicago, the business's time zone). Seeded from each cadence: the weekday from its
--    day name, the minutes from its "NN min". Only the Leadership L10's start time is known (9:00 AM, src/lib/clock.ts),
--    and the three SD L10s say only "Weekly", so their weekday stays null. Nothing is guessed. cadence is unchanged and
--    auto-save keeps reading its minutes.
-- 2. public.l10_set_meeting_schedule(key, weekday, time, minutes): hub admins only (42501 otherwise).
-- 3. l10._calendar_as(user, keys, from, to): the weekly occurrences in [from, to] (at most 62 days) of the meetings the
--    person holds the role for (app.has_role_for: a member of that L10, or hub_admin), optionally limited to keys.
--    Names, dates and times only: never meeting content. Meetings without a weekday have no occurrences.
-- 4. public.l10_my_calendar(from, to): the Hub's own page, as the signed-in person.
--    public.l10_partner_calendar(partner, email, from, to): service_role only, also limited to that partner's allowlist
--    (l10.partner_meetings). An unknown email gets an empty list, the same as a person with no meetings.

/* ── 1. Schedule columns ───────────────────────────────────────────────── */

alter table l10.meetings
  add column schedule_weekday smallint check (schedule_weekday between 0 and 6),
  add column schedule_time    time,
  add column schedule_minutes smallint check (schedule_minutes between 5 and 480),
  add column schedule_tz      text not null default 'America/Chicago' check (schedule_tz = 'America/Chicago');

update l10.meetings set
  schedule_weekday = case
    when cadence ~* '^sundays?\M'    then 0
    when cadence ~* '^mondays?\M'    then 1
    when cadence ~* '^tuesdays?\M'   then 2
    when cadence ~* '^wednesdays?\M' then 3
    when cadence ~* '^thursdays?\M'  then 4
    when cadence ~* '^fridays?\M'    then 5
    when cadence ~* '^saturdays?\M'  then 6
  end,
  schedule_minutes = substring(cadence from '(\d+)\s*min')::smallint;

update l10.meetings set schedule_time = '09:00' where key = 'leadership' and schedule_time is null;

/* ── 2. Admin setter ───────────────────────────────────────────────────── */

create function public.l10_set_meeting_schedule(p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.has_role_for((select auth.uid()), 'hub_admin') then
    raise exception 'only hub admins can change a meeting''s schedule' using errcode = '42501';
  end if;
  if p_weekday is not null and p_weekday not between 0 and 6 then
    raise exception 'the weekday must be 0 (Sunday) to 6' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  update l10.meetings set schedule_weekday = p_weekday, schedule_time = p_time, schedule_minutes = p_minutes
   where key = p_meeting_key;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  return jsonb_build_object('key', p_meeting_key, 'weekday', p_weekday, 'time', to_char(p_time, 'HH24:MI'), 'minutes', p_minutes);
end;
$$;
revoke all on function public.l10_set_meeting_schedule(text, smallint, time, smallint) from public, anon;
grant execute on function public.l10_set_meeting_schedule(text, smallint, time, smallint) to authenticated;

/* ── 3. Occurrences ────────────────────────────────────────────────────── */

create function l10._calendar_as(p_user uuid, p_keys text[], p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'the range must be 0 to 62 days' using errcode = '22023';
  end if;
  if p_user is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', m.key,
             'name', m.name,
             'team', m.team,
             'cadence', m.cadence,
             'date', to_char(d, 'YYYY-MM-DD'),
             'start_time', to_char(m.schedule_time, 'HH24:MI'),
             'minutes', m.schedule_minutes,
             'tz', m.schedule_tz)
           order by d, m.schedule_time nulls last, m.key)
    from l10.meetings m
    cross join generate_series(p_from, p_to, interval '1 day') as g(d)
    where m.schedule_weekday is not null
      and extract(dow from g.d) = m.schedule_weekday
      and (p_keys is null or m.key = any (p_keys))
      and app.has_role_for(p_user, l10.role_for(m.key))), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;

/* ── 4. Readers ────────────────────────────────────────────────────────── */

create function public.l10_my_calendar(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._calendar_as((select auth.uid()), null, p_from, p_to) $$;
revoke all on function public.l10_my_calendar(date, date) from public, anon;
grant execute on function public.l10_my_calendar(date, date) to authenticated;

create function public.l10_partner_calendar(p_partner text, p_email text, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select l10._calendar_as(l10._partner_user(p_email), l10._partner_keys(p_partner), p_from, p_to) $$;
revoke all on function public.l10_partner_calendar(text, text, date, date) from public, anon, authenticated;
grant execute on function public.l10_partner_calendar(text, text, date, date) to service_role;
