-- L10 meetings every 2 weeks (docs/calendar-design.md §5l).
--
-- A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to
-- Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change the date and time."
--
-- 1. l10.meetings gains schedule_every_weeks (1 = every week, the default; 2 = every other week) and
--    schedule_first_date (with 2: one date it is held on, on its weekday; the weeks alternate from there).
-- 2. l10._on_schedule(weekday, every_weeks, first_date, date): whether a date is one of the meeting's regular dates.
--    Every reader that plotted "every <weekday>" now asks it: the calendar (l10._calendar_as) and "Only this date"
--    (l10._set_occurrence_as: a regular date is cancelled or re-timed, any other date is an extra one).
-- 3. Setting the schedule (l10._set_schedule_as and its two public callers) takes p_every_weeks and p_first_date.
--    Left out (null), what is stored is kept, so an app that does not know about every 2 weeks never turns a
--    fortnightly meeting back into a weekly one; when such an app moves the weekday, the first date moves with it
--    (to the same week). No day set means every week. The attendees are told, as for any schedule change.
-- 4. The schedules reader (l10._schedules_as) returns every_weeks and first_date, so both Ask apps can offer it.

alter table l10.meetings
  add column schedule_every_weeks smallint not null default 1 check (schedule_every_weeks in (1, 2)),
  add column schedule_first_date date,
  add constraint meetings_every_two_weeks_has_a_date check (
    schedule_every_weeks = 1
    or (schedule_first_date is not null and schedule_weekday is not null and extract(dow from schedule_first_date) = schedule_weekday));

/* ── 2. The pattern ────────────────────────────────────────────────────── */

create function l10._on_schedule(p_weekday smallint, p_every_weeks smallint, p_first_date date, p_date date)
returns boolean language sql immutable set search_path = ''
as $$
  select p_weekday is not null and p_date is not null and extract(dow from p_date) = p_weekday
     and (coalesce(p_every_weeks, 1) = 1 or p_first_date is null or ((p_date - p_first_date) / 7) % 2 = 0)
$$;
revoke all on function l10._on_schedule(smallint, smallint, date, date) from public, anon, authenticated, service_role;

-- "Mon 10:00 AM · 90 min", "every other Tue 10:00 AM · 60 min (from Dec 8)", "no day set".
create function l10._schedule_words_every(p_weekday smallint, p_time time, p_minutes smallint, p_every_weeks smallint, p_first_date date)
returns text language sql immutable set search_path = ''
as $$
  select case when coalesce(p_every_weeks, 1) = 2 and p_weekday is not null
    then 'every other ' || l10._schedule_words(p_weekday, p_time, p_minutes)
         || coalesce(' (from ' || to_char(p_first_date, 'Mon FMDD') || ')', '')
    else l10._schedule_words(p_weekday, p_time, p_minutes) end
$$;
revoke all on function l10._schedule_words_every(smallint, time, smallint, smallint, date) from public, anon, authenticated, service_role;

/* ── 3. Setting it ─────────────────────────────────────────────────────── */

drop function public.l10_set_meeting_schedule(text, smallint, time, smallint);
drop function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint);
drop function l10._set_schedule_as(uuid, text, smallint, time, smallint);

create function l10._set_schedule_as(p_user uuid, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint,
                                     p_every_weeks smallint, p_first_date date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare old l10.meetings%rowtype; v_every smallint; v_first date;
begin
  if p_user is null or p_meeting_key is null or not app.has_role_for(p_user, l10.role_for(p_meeting_key)) then
    raise exception 'only this meeting''s attendees and admins can change its time' using errcode = '42501';
  end if;
  if p_weekday is not null and p_weekday not between 0 and 6 then
    raise exception 'the weekday must be 0 (Sunday) to 6' using errcode = '22023';
  end if;
  if p_minutes is not null and p_minutes not between 5 and 480 then
    raise exception 'the length must be 5 to 480 minutes' using errcode = '22023';
  end if;
  if p_every_weeks is not null and p_every_weeks not in (1, 2) then
    raise exception 'a meeting is every week or every 2 weeks' using errcode = '22023';
  end if;
  select * into old from l10.meetings where key = p_meeting_key for update;
  if not found then
    raise exception 'unknown meeting' using errcode = '22023';
  end if;
  if p_every_weeks is null then
    -- Not said: keep it. A first date follows a weekday moved by an app that does not know about every 2 weeks.
    v_every := old.schedule_every_weeks;
    v_first := case when old.schedule_first_date is not null and p_weekday is not null
                    then old.schedule_first_date - extract(dow from old.schedule_first_date)::int + p_weekday end;
  else
    v_every := p_every_weeks;
    v_first := case when p_every_weeks = 2 then p_first_date end;
    if p_every_weeks = 2 and (p_weekday is null or p_first_date is null or extract(dow from p_first_date) <> p_weekday) then
      raise exception 'every 2 weeks needs a day and a first date on that day' using errcode = '22023';
    end if;
  end if;
  if p_weekday is null or v_every = 1 then
    v_every := 1;
    v_first := null;
  end if;
  update l10.meetings set schedule_weekday = p_weekday, schedule_time = p_time, schedule_minutes = p_minutes,
                          schedule_every_weeks = v_every, schedule_first_date = v_first
   where key = p_meeting_key;
  if old.schedule_weekday is distinct from p_weekday or old.schedule_time is distinct from p_time
     or old.schedule_minutes is distinct from p_minutes or old.schedule_every_weeks is distinct from v_every
     or old.schedule_first_date is distinct from v_first then
    perform l10._notify_schedule_change(p_meeting_key, 'schedule:weekly',
      -- "Every week: ..." as before (20261217120000) when it stays weekly; "Regular schedule: ..." when every 2 weeks is involved.
      case when old.schedule_every_weeks = 1 and v_every = 1 then 'Every week: from ' else 'Regular schedule: from ' end
        || l10._schedule_words_every(old.schedule_weekday, old.schedule_time, old.schedule_minutes, old.schedule_every_weeks, old.schedule_first_date)
        || ' to ' || l10._schedule_words_every(p_weekday, p_time, p_minutes, v_every, v_first),
      p_user);
  end if;
  return jsonb_build_object('key', p_meeting_key, 'weekday', p_weekday, 'time', to_char(p_time, 'HH24:MI'), 'minutes', p_minutes,
                            'every_weeks', v_every, 'first_date', to_char(v_first, 'YYYY-MM-DD'));
end;
$$;
revoke all on function l10._set_schedule_as(uuid, text, smallint, time, smallint, smallint, date) from public, anon, authenticated, service_role;

-- The five-argument form (20261217120000) keeps working: the repeat is left as it is.
create function l10._set_schedule_as(p_user uuid, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._set_schedule_as(p_user, p_meeting_key, p_weekday, p_time, p_minutes, null::smallint, null::date) $$;
revoke all on function l10._set_schedule_as(uuid, text, smallint, time, smallint) from public, anon, authenticated, service_role;

create function public.l10_set_meeting_schedule(p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint,
                                                p_every_weeks smallint default null, p_first_date date default null)
returns jsonb
language sql security definer set search_path = ''
as $$ select l10._set_schedule_as((select auth.uid()), p_meeting_key, p_weekday, p_time, p_minutes, p_every_weeks, p_first_date) $$;
revoke all on function public.l10_set_meeting_schedule(text, smallint, time, smallint, smallint, date) from public, anon;
grant execute on function public.l10_set_meeting_schedule(text, smallint, time, smallint, smallint, date) to authenticated;

create function public.l10_partner_set_meeting_schedule(p_partner text, p_email text, p_meeting_key text, p_weekday smallint, p_time time, p_minutes smallint,
                                                        p_every_weeks smallint default null, p_first_date date default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_meeting_key is null or not (p_meeting_key = any (l10._partner_calendar_keys(p_partner))) then
    raise exception 'that meeting is not on this app''s calendar' using errcode = '42501';
  end if;
  return l10._set_schedule_as(l10._partner_user(p_email), p_meeting_key, p_weekday, p_time, p_minutes, p_every_weeks, p_first_date);
end;
$$;
revoke all on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint, smallint, date) from public, anon, authenticated;
grant execute on function public.l10_partner_set_meeting_schedule(text, text, text, smallint, time, smallint, smallint, date) to service_role;

/* ── 4. Reading it ─────────────────────────────────────────────────────── */

create or replace function l10._schedules_as(p_user uuid, p_keys text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', m.key,
           'name', m.name,
           'team', m.team,
           'cadence', m.cadence,
           'weekday', m.schedule_weekday,
           'start_time', to_char(m.schedule_time, 'HH24:MI'),
           'minutes', m.schedule_minutes,
           'tz', m.schedule_tz,
           'every_weeks', m.schedule_every_weeks,
           'first_date', to_char(m.schedule_first_date, 'YYYY-MM-DD'))
         order by m.key), '[]'::jsonb)
  from l10.meetings m
  where p_user is not null
    and (p_keys is null or m.key = any (p_keys))
    and app.has_role_for(p_user, l10.role_for(m.key))
$$;
revoke all on function l10._schedules_as(uuid, text[]) from public, anon, authenticated, service_role;

-- The calendar (20261220120000), with "every <weekday>" replaced by the meeting's pattern.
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
      where l10._on_schedule(m.schedule_weekday, m.schedule_every_weeks, m.schedule_first_date, g.d::date)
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
        and not l10._on_schedule(m.schedule_weekday, m.schedule_every_weeks, m.schedule_first_date, o.on_date)
        and (p_keys is null or m.key = any (p_keys))) x), '[]'::jsonb);
end;
$$;
revoke all on function l10._calendar_as(uuid, text[], date, date) from public, anon, authenticated, service_role;

-- "Only this date" (20261220120000), with a regular date being one on the meeting's pattern.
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
  regular := l10._on_schedule(m.schedule_weekday, m.schedule_every_weeks, m.schedule_first_date, p_date);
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
